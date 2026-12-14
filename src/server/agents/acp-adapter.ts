import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type {
  AgentDescriptor,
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

function extractModelsFromSession(res: AcpSessionResult): {
  models: AgentModelOption[];
  currentModelId?: string;
  usesConfigOption: boolean;
} {
  if (res.models?.availableModels && res.models.availableModels.length > 0) {
    return {
      models: res.models.availableModels.map((m) => ({
        id: m.modelId,
        name: m.name || m.modelId,
      })),
      currentModelId: res.models.currentModelId ?? res.models.availableModels[0]?.modelId,
      usesConfigOption: false,
    };
  }

  const modelOpt = res.configOptions?.find(
    (opt) => opt.id === 'model' || opt.category === 'model',
  );
  if (modelOpt?.options && modelOpt.options.length > 0) {
    return {
      models: modelOpt.options.map((o) => ({
        id: o.value,
        name: o.name || o.value,
      })),
      currentModelId: modelOpt.currentValue ?? modelOpt.options[0]?.value,
      usesConfigOption: true,
    };
  }

  return { models: [], currentModelId: undefined, usesConfigOption: false };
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
  private probePromise: Promise<{ models: AgentModelOption[]; defaultModelId?: string }> | null = null;
  private initResult: AcpInitializeResult | null = null;
  private cachedModels: AgentModelOption[] = [];
  private defaultModelId: string | undefined;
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
  ): Promise<{ models: AgentModelOption[]; defaultModelId?: string }> {
    if (this.cachedModels.length > 0) {
      return { models: this.cachedModels, defaultModelId: this.defaultModelId };
    }
    if (this.probePromise) {
      return this.probePromise;
    }

    this.probePromise = (async () => {
      const client = await this.ensureConnected(cwd);
      let probeSessionId: string | undefined;
      try {
        const res = await client.request<AcpSessionResult>(
          'session/new',
          { cwd, mcpServers: [] },
          20000,
        );
        probeSessionId = res?.sessionId;
        const extracted = extractModelsFromSession(res);
        if (extracted.models.length > 0) {
          this.cachedModels = extracted.models;
          this.defaultModelId = extracted.currentModelId;
          this.usesConfigOptionForModel = extracted.usesConfigOption;
        }
        return {
          models: this.cachedModels,
          defaultModelId: this.defaultModelId,
        };
      } finally {
        if (probeSessionId && client.isAlive) {
          client
            .request('session/close', { sessionId: probeSessionId }, 3000)
            .catch(() => {});
        }
        this.probePromise = null;
      }
    })();

    return this.probePromise;
  }

  async startSession(opts: {
    cwd: string;
    modelId?: string | null;
    resumeRemoteSessionId?: string | null;
  }): Promise<StartAgentSessionResult> {
    const client = await this.ensureConnected(opts.cwd);

    // If this remote session is already live in the current ACP process, reuse it!
    if (opts.resumeRemoteSessionId && this.knownSessions.has(opts.resumeRemoteSessionId)) {
      if (opts.modelId) {
        await this.applyModel(client, opts.resumeRemoteSessionId, opts.modelId);
      }
      return {
        remoteSessionId: opts.resumeRemoteSessionId,
        models: this.cachedModels,
        currentModelId: opts.modelId ?? this.defaultModelId,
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
        if (opts.modelId) {
          await this.applyModel(client, sid, opts.modelId);
        }
        return {
          remoteSessionId: sid,
          models: this.cachedModels,
          currentModelId: opts.modelId ?? extracted.currentModelId,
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
    this.knownSessions.add(res.sessionId);

    if (opts.modelId && opts.modelId !== extracted.currentModelId) {
      await this.applyModel(client, res.sessionId, opts.modelId);
    }

    return {
      remoteSessionId: res.sessionId,
      models: this.cachedModels,
      currentModelId: opts.modelId ?? extracted.currentModelId,
      resumed: false,
    };
  }

  private async applyModel(
    client: StdioJsonRpcClient,
    sessionId: string,
    modelId: string,
  ): Promise<void> {
    try {
      if (this.usesConfigOptionForModel) {
        await client.request(
          'session/set_config_option',
          { sessionId, configId: 'model', value: modelId },
          8000,
        );
      } else {
        await client.request(
          'session/set_model',
          { sessionId, modelId },
          8000,
        );
      }
    } catch {
      // Non-fatal: some ACP builds ignore model override or use configOption
    }
  }

  async sendTurn(opts: SendTurnOptions): Promise<{ stopReason?: string }> {
    const client = await this.ensureConnected(process.cwd());
    if (opts.modelId) {
      await this.applyModel(client, opts.remoteSessionId, opts.modelId);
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
