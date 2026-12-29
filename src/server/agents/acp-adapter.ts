import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  ApprovalOption,
  ToolCallRecord,
} from '../../shared/types.js';
import { StdioJsonRpcClient } from './jsonrpc.js';
import type {
  AdapterTurnEvent,
  AgentAdapter,
  PendingApprovalInput,
  SendTurnOptions,
  StartAgentSessionResult,
} from './types.js';

const execFileAsync = promisify(execFile);

interface AcpInitializeResult {
  protocolVersion?: number;
  agentInfo?: { name?: string; version?: string };
  agentCapabilities?: {
    loadSession?: boolean;
    sessionCapabilities?: {
      resume?: unknown;
      load?: unknown;
    };
  };
}

interface AcpSessionResult {
  sessionId: string;
  models?: {
    currentModelId?: string;
    availableModels?: Array<{ modelId: string; name?: string }>;
  };
  configOptions?: Array<{
    id: string;
    category?: string;
    currentValue?: string;
    options?: Array<{ value: string; name?: string }>;
  }>;
}

interface ActiveTurnContext {
  emit: (event: AdapterTurnEvent) => void;
  requestApproval: (input: PendingApprovalInput) => Promise<string>;
}

export interface AcpAdapterConfig {
  id: AgentId;
  name: string;
  command: string;
  args: string[];
  verifiedOnHost: boolean;
  notes?: string;
}

export async function findBinary(command: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync('which', [command], { timeout: 3000 });
    const resolved = stdout.trim().split('\n')[0]?.trim();
    return resolved || null;
  } catch {
    return null;
  }
}

function normalizeToolStatus(raw: unknown): ToolCallRecord['status'] {
  const s = String(raw ?? '').toLowerCase();
  if (s === 'completed' || s === 'done' || s === 'succeeded') return 'completed';
  if (s === 'failed' || s === 'error') return 'failed';
  if (s === 'denied' || s === 'cancelled' || s === 'rejected') return 'denied';
  if (s === 'in_progress' || s === 'running') return 'running';
  return 'pending';
}

function stringifyCompact(value: unknown, maxLen = 1800): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value.slice(0, maxLen);
  try {
    return JSON.stringify(value, null, 2).slice(0, maxLen);
  } catch {
    return String(value).slice(0, maxLen);
  }
}

function parseModelOption(id: string, rawName?: string): AgentModelOption {
  const name = rawName?.trim() || id;
  if (id.includes('/')) {
    const slashIdx = id.indexOf('/');
    const providerId = id.slice(0, slashIdx).toLowerCase();
    const fallbackModel = id.slice(slashIdx + 1);
    const nameParts = name.split(/\s+\/\s+/);
    if (nameParts.length >= 2) {
      return {
        id,
        name,
        providerId,
        providerName: nameParts[0].trim(),
        displayName: nameParts.slice(1).join(' / ').trim(),
      };
    }
    return {
      id,
      name,
      providerId,
      providerName: providerId.toUpperCase(),
      displayName: fallbackModel,
    };
  }

  const lower = id.toLowerCase();
  let providerId = 'default';
  let providerName = 'Default';
  if (lower.startsWith('claude')) {
    providerId = 'anthropic';
    providerName = 'Anthropic';
  } else if (lower.startsWith('gemini') || name.toLowerCase().includes('gemini') || name.toLowerCase().includes('orchestrator')) {
    providerId = 'google';
    providerName = 'Google';
  } else if (lower.startsWith('gpt') || lower.startsWith('o1') || lower.startsWith('o3') || lower.startsWith('o4')) {
    providerId = 'openai';
    providerName = 'OpenAI';
  }

  return {
    id,
    name,
    providerId,
    providerName,
    displayName: name,
  };
}

function extractModelsFromSession(res: AcpSessionResult): {
  models: AgentModelOption[];
  currentModelId?: string;
  usesConfigOption: boolean;
  effortOptions: AgentEffortOption[];
  currentEffort?: string;
  effortConfigId?: string;
} {
  // Extract reasoning / thought_level config option if exposed by the agent
  const effortOpt = res.configOptions?.find(
    (opt) =>
      opt.id === 'thought_level' ||
      opt.category === 'thought_level' ||
      opt.id === 'reasoning_effort' ||
      opt.id === 'effort',
  );
  const effortOptions: AgentEffortOption[] = (effortOpt?.options ?? []).map((o) => ({
    id: o.value,
    name: o.name || o.value,
  }));
  const currentEffort = effortOpt?.currentValue ?? effortOptions[0]?.id;
  const effortConfigId = effortOpt?.id;

  // Prefer structured configOptions model list (separates base model from thought_level!)
  const modelOpt = res.configOptions?.find(
    (opt) => opt.id === 'model' || opt.category === 'model',
  );
  if (modelOpt?.options && modelOpt.options.length > 0) {
    return {
      models: modelOpt.options.map((o) => parseModelOption(o.value, o.name)),
      currentModelId: modelOpt.currentValue ?? modelOpt.options[0]?.value,
      usesConfigOption: true,
      effortOptions,
      currentEffort,
      effortConfigId,
    };
  }

  if (res.models?.availableModels && res.models.availableModels.length > 0) {
    return {
      models: res.models.availableModels.map((m) => parseModelOption(m.modelId, m.name)),
      currentModelId: res.models.currentModelId ?? res.models.availableModels[0]?.modelId,
      usesConfigOption: false,
      effortOptions,
      currentEffort,
      effortConfigId,
    };
  }

  return {
    models: [],
    currentModelId: undefined,
    usesConfigOption: false,
    effortOptions,
    currentEffort,
    effortConfigId,
  };
}

/**
 * Unified ACP v1 (Agent Client Protocol) adapter over stdio JSON-RPC 2.0.
 * Shared by Antigravity (`agy acp`) and OpenCode (`opencode acp`).
 */
export class AcpAgentAdapter implements AgentAdapter {
  readonly id: AgentId;
  private readonly cfg: AcpAdapterConfig;
  private client: StdioJsonRpcClient | null = null;
  private initPromise: Promise<void> | null = null;
  private probePromises = new Map<
    string,
    Promise<{
      models: AgentModelOption[];
      defaultModelId?: string;
      effortOptions?: AgentEffortOption[];
      defaultEffort?: string;
    }>
  >();
  private modelEffortsCache = new Map<
    string,
    {
      effortOptions: AgentEffortOption[];
      defaultEffort?: string;
      effortConfigId?: string;
    }
  >();
  private initResult: AcpInitializeResult | null = null;
  private cachedModels: AgentModelOption[] = [];
  private defaultModelId: string | undefined;
  private cachedEfforts: AgentEffortOption[] = [];
  private defaultEffort: string | undefined;
  private effortConfigId: string | undefined;
  private usesConfigOptionForModel = false;
  private status: AgentStatusState = 'available';
  private activeTurns = new Map<string, ActiveTurnContext>();
  private knownSessions = new Set<string>();

  constructor(cfg: AcpAdapterConfig) {
    this.id = cfg.id;
    this.cfg = cfg;
  }

  async describe(): Promise<AgentDescriptor> {
    const bin = await findBinary(this.cfg.command);
    const installed = Boolean(bin);
    let state: AgentStatusState = installed ? this.status : 'unavailable';
    if (installed && this.client?.isAlive) {
      state = this.activeTurns.size > 0 ? 'busy' : 'connected';
    }

    return {
      id: this.id,
      name: this.cfg.name,
      protocol: 'acp',
      command: `${this.cfg.command} ${this.cfg.args.join(' ')}`,
      installed,
      verifiedOnHost: this.cfg.verifiedOnHost,
      status: state,
      version: this.initResult?.agentInfo?.version,
      models: this.cachedModels,
      defaultModelId: this.defaultModelId,
      effortOptions: this.cachedEfforts,
      defaultEffort: this.defaultEffort,
      notes: this.cfg.notes,
    };
  }

  private async ensureConnected(cwd: string): Promise<StdioJsonRpcClient> {
    if (this.client?.isAlive && this.initResult) {
      return this.client;
    }

    if (this.initPromise) {
      await this.initPromise;
      if (this.client?.isAlive) return this.client;
    }

    this.initPromise = (async () => {
      const bin = await findBinary(this.cfg.command);
      if (!bin) {
        this.status = 'unavailable';
        throw new Error(
          `CLI "${this.cfg.command}" is not installed or not in PATH.`,
        );
      }

      const client = new StdioJsonRpcClient({
        command: bin,
        args: this.cfg.args,
        cwd,
        includeJsonRpcField: true,
        onExit: () => {
          if (this.client === client) {
            this.client = null;
            this.initResult = null;
            this.knownSessions.clear();
            this.status = 'available';
          }
        },
      });

      client.onNotification((method, params) => {
        if (method === 'session/update') {
          this.handleSessionUpdate(params);
        }
      });

      client.setServerRequestHandler(async (method, params) => {
        if (method === 'session/request_permission') {
          return this.handlePermissionRequest(params);
        }
        throw new Error(`Unsupported ACP client request: ${method}`);
      });

      const initRes = await client.request<AcpInitializeResult>(
        'initialize',
        {
          protocolVersion: 1,
          clientInfo: {
            name: 'socratic-lab',
            version: '0.1.0',
          },
          clientCapabilities: {},
        },
        15000,
      );

      this.client = client;
      this.initResult = initRes;
      this.status = 'connected';
    })();

    try {
      await this.initPromise;
    } catch (err) {
      this.status = 'error';
      throw err;
    } finally {
      this.initPromise = null;
    }

    return this.client!;
  }

  private handleSessionUpdate(rawParams: unknown): void {
    const params = rawParams as {
      sessionId?: string;
      update?: Record<string, unknown>;
    };
    const sessionId = params?.sessionId;
    const update = params?.update;
    if (!sessionId || !update) return;

    const turn = this.activeTurns.get(sessionId);
    if (!turn) return;

    const kind = String(update.sessionUpdate ?? update.type ?? '');

    if (kind === 'agent_message_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined;
      const delta = content?.text ?? (typeof update.text === 'string' ? update.text : '');
      if (delta) {
        turn.emit({ type: 'text_delta', delta });
      }
      return;
    }

    if (kind === 'agent_thought_chunk' || kind === 'agent_thought') {
      const content = update.content as { type?: string; text?: string } | undefined;
      const delta = content?.text ?? (typeof update.text === 'string' ? update.text : '');
      if (delta) {
        turn.emit({ type: 'thinking_delta', delta });
      }
      return;
    }

    if (kind === 'tool_call' || kind === 'tool_call_update') {
      const id = String(update.toolCallId ?? update.id ?? `tool-${Date.now()}`);
      const title = String(update.title ?? update.name ?? 'Tool Call');
      const toolCall: ToolCallRecord = {
        id,
        title,
        kind: typeof update.kind === 'string' ? update.kind : undefined,
        status: normalizeToolStatus(update.status ?? (kind === 'tool_call' ? 'running' : 'completed')),
        input: stringifyCompact(update.rawInput ?? update.input),
        output: stringifyCompact(update.rawOutput ?? update.content ?? update.output),
      };
      turn.emit({ type: 'tool_call', toolCall });
      return;
    }

    if (kind === 'usage_update') {
      const used = typeof update.used === 'number' ? update.used : undefined;
      const size = typeof update.size === 'number' ? update.size : undefined;
      const meta = update._meta as
        | { antigravity?: { turnUsage?: { inputTokens?: number; outputTokens?: number; totalTokens?: number } } }
        | undefined;
      const turnUsage = meta?.antigravity?.turnUsage;
      turn.emit({
        type: 'usage',
        usage: {
          inputTokens: turnUsage?.inputTokens,
          outputTokens: turnUsage?.outputTokens,
          totalTokens: turnUsage?.totalTokens ?? used,
          contextUsed: used,
          contextSize: size,
        },
      });
      return;
    }

    if (kind === 'session_info_update' && typeof update.title === 'string') {
      turn.emit({ type: 'session_info', title: update.title });
    }
  }

  private async handlePermissionRequest(rawParams: unknown): Promise<unknown> {
    const params = rawParams as {
      sessionId?: string;
      toolCall?: {
        toolCallId?: string;
        title?: string;
        kind?: string;
        rawInput?: unknown;
      };
      options?: Array<{
        optionId?: string;
        id?: string;
        name?: string;
        kind?: string;
      }>;
    };

    const sessionId = params?.sessionId;
    const turn = sessionId ? this.activeTurns.get(sessionId) : undefined;

    const options: ApprovalOption[] = (params?.options ?? []).map((opt) => {
      const id = String(opt.optionId ?? opt.id ?? 'allow');
      const rawKind = String(opt.kind ?? '').toLowerCase();
      let kind: ApprovalOption['kind'] = 'allow_once';
      if (rawKind.includes('reject') || rawKind.includes('deny') || rawKind.includes('cancel')) {
        kind = 'deny';
      } else if (rawKind.includes('always')) {
        kind = 'allow_always';
      }
      return {
        id,
        label: opt.name || id,
        kind,
      };
    });

    if (options.length === 0) {
      options.push(
        { id: 'allow_once', label: 'Allow Once', kind: 'allow_once' },
        { id: 'reject_once', label: 'Deny', kind: 'deny' },
      );
    }

    // Fail closed if no interactive session is attached
    if (!turn) {
      return { outcome: { outcome: 'cancelled' } };
    }

    const rawInput = params?.toolCall?.rawInput as Record<string, unknown> | undefined;
    const command =
      typeof rawInput?.command === 'string'
        ? rawInput.command
        : typeof rawInput?.CommandLine === 'string'
          ? rawInput.CommandLine
          : undefined;

    const chosenId = await turn.requestApproval({
      toolCallId: params?.toolCall?.toolCallId,
      title: params?.toolCall?.title || 'Agent requests tool permission',
      kind: params?.toolCall?.kind,
      command,
      rawInput: params?.toolCall?.rawInput,
      options,
    });

    if (chosenId === '__cancelled__') {
      return { outcome: { outcome: 'cancelled' } };
    }
    return {
      outcome: {
        outcome: 'selected',
        optionId: chosenId,
      },
    };
  }

  async probeModels(
    cwd: string,
    modelId?: string | null,
    forceRefresh = false,
  ): Promise<{
    models: AgentModelOption[];
    defaultModelId?: string;
    effortOptions?: AgentEffortOption[];
    defaultEffort?: string;
  }> {
    const requestedModel = modelId?.trim() || null;

    if (!forceRefresh && !requestedModel && this.cachedModels.length > 0) {
      return {
        models: this.cachedModels,
        defaultModelId: this.defaultModelId,
        effortOptions: this.cachedEfforts,
        defaultEffort: this.defaultEffort,
      };
    }

    if (
      !forceRefresh && requestedModel &&
      this.cachedModels.length > 0 &&
      this.modelEffortsCache.has(requestedModel)
    ) {
      const cached = this.modelEffortsCache.get(requestedModel)!;
      return {
        models: this.cachedModels,
        defaultModelId: this.defaultModelId,
        effortOptions: cached.effortOptions,
        defaultEffort: cached.defaultEffort,
      };
    }

    const inflightKey = requestedModel ?? '__default__';
    const existing = this.probePromises.get(inflightKey);
    if (existing) {
      return existing;
    }

    const promise = (async () => {
      let client: StdioJsonRpcClient | undefined;
      let probeSessionId: string | undefined;
      try {
        client = await this.ensureConnected(cwd);
        const res = await client.request<AcpSessionResult>(
          'session/new',
          { cwd, mcpServers: [] },
          20000,
        );
        probeSessionId = res?.sessionId;
        let extracted = extractModelsFromSession(res);
        if (forceRefresh) {
          if (!extracted.models.length) throw new Error('Agent returned no models');
          this.modelEffortsCache.clear();
        }
        if (extracted.models.length > 0) {
          this.cachedModels = extracted.models;
          this.defaultModelId = extracted.currentModelId;
          this.usesConfigOptionForModel = extracted.usesConfigOption;
        }
        if (extracted.currentModelId) {
          this.modelEffortsCache.set(extracted.currentModelId, {
            effortOptions: extracted.effortOptions,
            defaultEffort: extracted.currentEffort,
            effortConfigId: extracted.effortConfigId,
          });
        }

        // OpenCode exposes per-model `effort` configOptions ONLY after switching to that model!
        if (
          requestedModel &&
          probeSessionId &&
          requestedModel !== extracted.currentModelId
        ) {
          const updated = await this.applyModel(client, probeSessionId, requestedModel);
          if (updated) {
            extracted = extractModelsFromSession({
              sessionId: probeSessionId,
              configOptions: updated.configOptions,
              models: updated.models,
            });
          } else {
            extracted = {
              ...extracted,
              effortOptions: [],
              currentEffort: undefined,
            };
          }
          this.modelEffortsCache.set(requestedModel, {
            effortOptions: extracted.effortOptions,
            defaultEffort: extracted.currentEffort,
            effortConfigId: extracted.effortConfigId,
          });
        }

        if (extracted.effortOptions.length > 0) {
          this.cachedEfforts = extracted.effortOptions;
          this.defaultEffort = extracted.currentEffort;
          this.effortConfigId = extracted.effortConfigId;
        } else if (requestedModel) {
          this.cachedEfforts = [];
          this.defaultEffort = undefined;
        }

        return {
          models: this.cachedModels,
          defaultModelId: this.defaultModelId,
          effortOptions: extracted.effortOptions,
          defaultEffort: extracted.currentEffort,
        };
      } finally {
        if (probeSessionId && client?.isAlive) {
          client
            .request('session/close', { sessionId: probeSessionId }, 3000)
            .catch(() => {});
        }
        this.probePromises.delete(inflightKey);
      }
    })();

    this.probePromises.set(inflightKey, promise);
    return promise;
  }

  async startSession(opts: {
    cwd: string;
    modelId?: string | null;
    reasoningEffort?: string | null;
    resumeRemoteSessionId?: string | null;
  }): Promise<StartAgentSessionResult> {
    const client = await this.ensureConnected(opts.cwd);

    // If this remote session is already live in the current ACP process, reuse it!
    if (opts.resumeRemoteSessionId && this.knownSessions.has(opts.resumeRemoteSessionId)) {
      if (opts.modelId) {
        await this.applyModel(client, opts.resumeRemoteSessionId, opts.modelId);
      }
      if (opts.reasoningEffort) {
        await this.applyEffort(client, opts.resumeRemoteSessionId, opts.reasoningEffort);
      }
      return {
        remoteSessionId: opts.resumeRemoteSessionId,
        models: this.cachedModels,
        currentModelId: opts.modelId ?? this.defaultModelId,
        effortOptions: this.cachedEfforts,
        currentEffort: opts.reasoningEffort ?? this.defaultEffort,
        resumed: true,
      };
    }

    // Attempt native ACP session/resume if supported by the agent
    if (
      opts.resumeRemoteSessionId &&
      this.initResult?.agentCapabilities?.sessionCapabilities?.resume
    ) {
      try {
        const res = await client.request<AcpSessionResult>(
          'session/resume',
          {
            sessionId: opts.resumeRemoteSessionId,
            cwd: opts.cwd,
            mcpServers: [],
          },
          15000,
        );
        const sid = res?.sessionId || opts.resumeRemoteSessionId;
        this.knownSessions.add(sid);
        const extracted = extractModelsFromSession(res ?? { sessionId: sid });
        if (extracted.models.length > 0) {
          this.cachedModels = extracted.models;
          this.defaultModelId = extracted.currentModelId;
          this.usesConfigOptionForModel = extracted.usesConfigOption;
        }
        if (extracted.effortOptions.length > 0) {
          this.cachedEfforts = extracted.effortOptions;
          this.defaultEffort = extracted.currentEffort;
          this.effortConfigId = extracted.effortConfigId;
        }
        if (opts.modelId) {
          await this.applyModel(client, sid, opts.modelId);
        }
        if (opts.reasoningEffort) {
          await this.applyEffort(client, sid, opts.reasoningEffort);
        }
        return {
          remoteSessionId: sid,
          models: this.cachedModels,
          currentModelId: opts.modelId ?? extracted.currentModelId,
          effortOptions: this.cachedEfforts,
          currentEffort: opts.reasoningEffort ?? extracted.currentEffort,
          resumed: true,
        };
      } catch {
        // Fall through to creating a new remote session; caller will inject saved history transcript
      }
    }

    const res = await client.request<AcpSessionResult>(
      'session/new',
      {
        cwd: opts.cwd,
        mcpServers: [],
      },
      20000,
    );

    const extracted = extractModelsFromSession(res);
    if (extracted.models.length > 0) {
      this.cachedModels = extracted.models;
      this.defaultModelId = extracted.currentModelId;
      this.usesConfigOptionForModel = extracted.usesConfigOption;
    }
    if (extracted.effortOptions.length > 0) {
      this.cachedEfforts = extracted.effortOptions;
      this.defaultEffort = extracted.currentEffort;
      this.effortConfigId = extracted.effortConfigId;
    }
    this.knownSessions.add(res.sessionId);

    if (opts.modelId && opts.modelId !== extracted.currentModelId) {
      const updated = await this.applyModel(client, res.sessionId, opts.modelId);
      if (updated?.configOptions) {
        const nextExtracted = extractModelsFromSession({
          sessionId: res.sessionId,
          configOptions: updated.configOptions,
          models: updated.models,
        });
        this.cachedEfforts = nextExtracted.effortOptions;
        this.defaultEffort = nextExtracted.currentEffort;
        this.effortConfigId = nextExtracted.effortConfigId;
        this.modelEffortsCache.set(opts.modelId, {
          effortOptions: nextExtracted.effortOptions,
          defaultEffort: nextExtracted.currentEffort,
          effortConfigId: nextExtracted.effortConfigId,
        });
      }
    }
    if (opts.reasoningEffort && opts.reasoningEffort !== this.defaultEffort) {
      await this.applyEffort(client, res.sessionId, opts.reasoningEffort);
    }

    return {
      remoteSessionId: res.sessionId,
      models: this.cachedModels,
      currentModelId: opts.modelId ?? extracted.currentModelId,
      effortOptions: this.cachedEfforts,
      currentEffort: opts.reasoningEffort ?? this.defaultEffort,
      resumed: false,
    };
  }

  private async applyEffort(
    client: StdioJsonRpcClient,
    sessionId: string,
    effort: string,
  ): Promise<void> {
    if (!this.effortConfigId) return;
    try {
      await client.request(
        'session/set_config_option',
        { sessionId, configId: this.effortConfigId, value: effort },
        8000,
      );
    } catch {
      // Non-fatal
    }
  }

  private async applyModel(
    client: StdioJsonRpcClient,
    sessionId: string,
    modelId: string,
  ): Promise<Partial<AcpSessionResult> | null> {
    try {
      if (this.usesConfigOptionForModel) {
        const res = await client.request<Partial<AcpSessionResult>>(
          'session/set_config_option',
          { sessionId, configId: 'model', value: modelId },
          8000,
        );
        if (res?.configOptions) {
          const extracted = extractModelsFromSession({
            sessionId,
            configOptions: res.configOptions,
          });
          this.cachedEfforts = extracted.effortOptions;
          this.defaultEffort = extracted.currentEffort;
          this.effortConfigId = extracted.effortConfigId;
          this.modelEffortsCache.set(modelId, {
            effortOptions: extracted.effortOptions,
            defaultEffort: extracted.currentEffort,
            effortConfigId: extracted.effortConfigId,
          });
        }
        return res ?? null;
      }
      await client.request(
        'session/set_model',
        { sessionId, modelId },
        8000,
      );
      return null;
    } catch {
      // Non-fatal: some ACP builds ignore model override or use configOption
      return null;
    }
  }

  async sendTurn(opts: SendTurnOptions): Promise<{ stopReason?: string }> {
    const client = await this.ensureConnected(process.cwd());
    if (opts.modelId) {
      await this.applyModel(client, opts.remoteSessionId, opts.modelId);
    }
    if (opts.reasoningEffort) {
      await this.applyEffort(client, opts.remoteSessionId, opts.reasoningEffort);
    }

    this.activeTurns.set(opts.remoteSessionId, {
      emit: opts.emit,
      requestApproval: opts.requestApproval,
    });
    this.status = 'busy';

    try {
      const result = await client.request<{ stopReason?: string; usage?: Record<string, number> }>(
        'session/prompt',
        {
          sessionId: opts.remoteSessionId,
          prompt: [{ type: 'text', text: opts.prompt }],
        },
        0,
      );

      if (result?.usage) {
        opts.emit({
          type: 'usage',
          usage: {
            inputTokens: result.usage.inputTokens,
            outputTokens: result.usage.outputTokens,
            totalTokens: result.usage.totalTokens,
          },
        });
      }

      return { stopReason: result?.stopReason };
    } finally {
      this.activeTurns.delete(opts.remoteSessionId);
      this.status = this.activeTurns.size > 0 ? 'busy' : 'connected';
    }
  }

  async cancelTurn(remoteSessionId: string): Promise<void> {
    if (!this.client?.isAlive) return;
    try {
      this.client.notify('session/cancel', { sessionId: remoteSessionId });
    } catch {
      // ignore
    }
  }

  async dispose(): Promise<void> {
    this.activeTurns.clear();
    this.knownSessions.clear();
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
    this.initResult = null;
    this.status = 'available';
  }
}
