import type {
  AgentDescriptor,
  AgentStatusState,
  ApprovalOption,
  ToolCallRecord,
} from '../../shared/types.js';
import { findBinary } from './acp-adapter.js';
import { StdioJsonRpcClient } from './jsonrpc.js';
import type {
  AdapterTurnEvent,
  AgentAdapter,
  PendingApprovalInput,
  SendTurnOptions,
  StartAgentSessionResult,
} from './types.js';

interface CodexModel {
  id: string;
  model?: string;
  displayName?: string;
  isDefault?: boolean;
  hidden?: boolean;
  supportedReasoningEfforts?: { reasoningEffort: string }[];
  defaultReasoningEffort?: string;
}

interface CodexModelPage {
  data: CodexModel[];
  nextCursor?: string | null;
}

interface CodexTurnContext {
  emit: (event: AdapterTurnEvent) => void;
  requestApproval: (input: PendingApprovalInput) => Promise<string>;
  resolveDone: (stopReason?: string) => void;
  rejectDone: (err: Error) => void;
}

/**
 * Adapter for OpenAI Codex CLI `codex app-server` (bidirectional JSON-RPC over stdio).
 *
 * Protocol flow:
 *   initialize -> initialized (notification)
 *   -> thread/start (or thread/resume)
 *   -> turn/start
 *   <- item/agentMessage/delta, item/reasoning/textDelta, item/started, item/completed, turn/completed
 *   <- item/commandExecution/requestApproval, item/fileChange/requestApproval (server -> client request)
 *
 */
export class CodexAppServerAdapter implements AgentAdapter {
  readonly id = 'codex' as const;
  private readonly command: string;
  private client: StdioJsonRpcClient | null = null;
  private initialized = false;
  private status: AgentStatusState = 'available';
  private activeTurns = new Map<string, CodexTurnContext>();
  private knownThreads = new Set<string>();

  constructor(command = process.env.CODEX_BIN?.trim() || 'codex') {
    this.command = command;
  }

  async describe(): Promise<AgentDescriptor> {
    const bin = await findBinary(this.command);
    const installed = Boolean(bin);
    let state: AgentStatusState = installed ? this.status : 'unavailable';
    if (installed && this.client?.isAlive) {
      state = this.activeTurns.size > 0 ? 'busy' : 'connected';
    }

    return {
      id: this.id,
      name: 'Codex CLI (app-server)',
      protocol: 'codex-app-server',
      command: `${this.command} app-server`,
      installed,
      verifiedOnHost: false,
      status: state,
      models: this.catalog.map(({ id, displayName }) => ({
        id, name: displayName || id, displayName: displayName || id,
        providerId: 'openai', providerName: 'OpenAI',
      })),
      defaultModelId: this.catalog.find((m) => m.isDefault)?.id ?? this.catalog[0]?.id,
      ...this.effortsFor(),
      notes: installed
        ? 'Uses `codex app-server` JSON-RPC protocol.'
        : 'Codex CLI (`codex`) is not installed on this machine. Install `@openai/codex` and sign in to enable.',
    };
  }

  private catalog: CodexModel[] = [];
  private connecting?: Promise<StdioJsonRpcClient>;

  private effortsFor(modelId?: string | null) {
    const model = this.catalog.find((m) => m.id === modelId)
      ?? this.catalog.find((m) => m.isDefault) ?? this.catalog[0];
    return {
      effortOptions: model?.supportedReasoningEfforts?.map(({ reasoningEffort: id }) => ({
        id, name: id.charAt(0).toUpperCase() + id.slice(1),
      })) ?? [],
      defaultEffort: model?.defaultReasoningEffort,
    };
  }

  async probeModels(cwd: string, modelId?: string | null) {
    const client = await this.ensureConnected(cwd);
    const models = new Map<string, CodexModel>();
    const seen = new Set<string>();
    let cursor: string | undefined;
    do {
      const page: CodexModelPage = await client.request('model/list', { cursor, limit: 100 }, 15000);
      for (const model of page.data) {
        const id = model.model || model.id;
        if (id && !model.hidden) models.set(id, { ...model, id });
      }
      cursor = page.nextCursor || undefined;
      if (cursor && seen.has(cursor)) throw new Error('Codex repeated a model list cursor');
      if (cursor) seen.add(cursor);
    } while (cursor);
    if (!models.size) throw new Error('Codex returned no available models');
    this.catalog = [...models.values()];
    return { ...await this.describe(), ...this.effortsFor(modelId) };
  }

  private ensureConnected(cwd: string) {
    return this.connecting ??= this.connect(cwd).finally(() => {
      this.connecting = undefined;
    });
  }

  private async connect(cwd: string): Promise<StdioJsonRpcClient> {
    if (this.client?.isAlive && this.initialized) {
      return this.client;
    }

    const bin = await findBinary(this.command);
    if (!bin) {
      this.status = 'unavailable';
      throw new Error(
        `Codex CLI ("${this.command}") is not installed or not in PATH.`,
      );
    }

    const client = new StdioJsonRpcClient({
      command: bin,
      args: ['app-server'],
      cwd,
      includeJsonRpcField: false,
      onExit: () => {
        if (this.client === client) {
          this.client = null;
          this.initialized = false;
          this.knownThreads.clear();
          this.status = 'available';
          for (const [tid, ctx] of this.activeTurns) {
            ctx.rejectDone(new Error('codex app-server exited unexpectedly'));
            this.activeTurns.delete(tid);
          }
        }
      },
    });

    client.onNotification((method, params) => {
      this.handleNotification(method, params);
    });

    client.setServerRequestHandler(async (method, params) => {
      return this.handleServerRequest(method, params);
    });

    await client.request(
      'initialize',
      {
        clientInfo: {
          name: 'socratic-lab',
          title: 'Socratic Lab',
          version: '0.1.0',
        },
      },
      15000,
    );
    client.notify('initialized', {});

    this.client = client;
    this.initialized = true;
    this.status = 'connected';
    return client;
  }

  private findTurnContext(params: Record<string, unknown>): CodexTurnContext | undefined {
    const threadId =
      typeof params.threadId === 'string'
        ? params.threadId
        : typeof (params.turn as { threadId?: string } | undefined)?.threadId === 'string'
          ? (params.turn as { threadId?: string }).threadId
          : undefined;
    if (threadId && this.activeTurns.has(threadId)) {
      return this.activeTurns.get(threadId);
    }
    // Fallback if only one turn is active
    if (this.activeTurns.size === 1) {
      return this.activeTurns.values().next().value;
    }
    return undefined;
  }

  private handleNotification(method: string, rawParams: unknown): void {
    const params = (rawParams ?? {}) as Record<string, unknown>;
    const turn = this.findTurnContext(params);
    if (!turn) return;

    if (
      method === 'item/agentMessage/delta' ||
      method === 'codex/event/agent_message_delta'
    ) {
      const delta = typeof params.delta === 'string' ? params.delta : '';
      if (delta) turn.emit({ type: 'text_delta', delta });
      return;
    }

    if (
      method === 'item/reasoning/textDelta' ||
      method === 'item/reasoning/summaryTextDelta'
    ) {
      const delta = typeof params.delta === 'string' ? params.delta : '';
      if (delta) turn.emit({ type: 'thinking_delta', delta });
      return;
    }

    if (method === 'item/started' || method === 'item/completed') {
      const item = (params.item ?? {}) as Record<string, unknown>;
      const itemType = String(item.type ?? '');
      if (
        itemType === 'commandExecution' ||
        itemType === 'fileChange' ||
        itemType === 'mcpToolCall'
      ) {
        const tc: ToolCallRecord = {
          id: String(item.id ?? `codex-item-${Date.now()}`),
          title: String(item.command ?? item.tool ?? itemType),
          kind: itemType,
          status: method === 'item/completed' ? 'completed' : 'running',
          input:
            typeof item.command === 'string'
              ? item.command
              : item.arguments
                ? JSON.stringify(item.arguments)
                : undefined,
          output:
            typeof item.aggregatedOutput === 'string'
              ? item.aggregatedOutput.slice(0, 1800)
              : undefined,
        };
        turn.emit({ type: 'tool_call', toolCall: tc });
      }
      return;
    }

    if (method === 'turn/completed') {
      const turnObj = (params.turn ?? {}) as { status?: string; error?: { message?: string } };
      if (turnObj.status === 'failed' && turnObj.error?.message) {
        turn.rejectDone(new Error(turnObj.error.message));
      } else {
        turn.resolveDone(turnObj.status ?? 'completed');
      }
    }
  }

  private async handleServerRequest(method: string, rawParams: unknown): Promise<unknown> {
    const params = (rawParams ?? {}) as Record<string, unknown>;
    const turn = this.findTurnContext(params);

    if (
      method === 'item/commandExecution/requestApproval' ||
      method === 'item/fileChange/requestApproval'
    ) {
      if (!turn) {
        return { decision: 'decline' };
      }

      const isCommand = method.includes('commandExecution');
      const options: ApprovalOption[] = [
        { id: 'accept', label: 'Allow Once', kind: 'allow_once' },
        { id: 'acceptForSession', label: 'Allow for Session', kind: 'allow_always' },
        { id: 'decline', label: 'Deny', kind: 'deny' },
      ];

      const decision = await turn.requestApproval({
        toolCallId: typeof params.itemId === 'string' ? params.itemId : undefined,
        title: isCommand ? 'Codex wants to run a shell command' : 'Codex wants to edit files',
        kind: isCommand ? 'commandExecution' : 'fileChange',
        description: typeof params.reason === 'string' ? params.reason : undefined,
        command: typeof params.command === 'string' ? params.command : undefined,
        rawInput: params,
        options,
      });

      return { decision: decision === '__cancelled__' ? 'cancel' : decision };
    }

    throw new Error(`Unsupported Codex App Server request: ${method}`);
  }

  async startSession(opts: {
    cwd: string;
    modelId?: string | null;
    resumeRemoteSessionId?: string | null;
  }): Promise<StartAgentSessionResult> {
    const client = await this.ensureConnected(opts.cwd);

    if (opts.resumeRemoteSessionId && this.knownThreads.has(opts.resumeRemoteSessionId)) {
      return {
        remoteSessionId: opts.resumeRemoteSessionId,
        models: [],
        currentModelId: opts.modelId ?? undefined,
        resumed: true,
      };
    }

    if (opts.resumeRemoteSessionId) {
      try {
        const res = await client.request<{ thread?: { id?: string } }>(
          'thread/resume',
          { threadId: opts.resumeRemoteSessionId },
          15000,
        );
        const tid = res?.thread?.id || opts.resumeRemoteSessionId;
        this.knownThreads.add(tid);
        return {
          remoteSessionId: tid,
          models: [],
          currentModelId: opts.modelId ?? undefined,
          resumed: true,
        };
      } catch {
        // Fall through to thread/start
      }
    }

    const res = await client.request<{ thread: { id: string } }>(
      'thread/start',
      {
        cwd: opts.cwd,
        approvalPolicy: 'on-request',
        model: opts.modelId || undefined,
      },
      15000,
    );

    const threadId = res.thread.id;
    this.knownThreads.add(threadId);
    return {
      remoteSessionId: threadId,
      models: [],
      currentModelId: opts.modelId ?? undefined,
      resumed: false,
    };
  }

  async sendTurn(opts: SendTurnOptions): Promise<{ stopReason?: string }> {
    const client = await this.ensureConnected(process.cwd());
    this.status = 'busy';

    return new Promise<{ stopReason?: string }>((resolve, reject) => {
      const cleanup = () => {
        this.activeTurns.delete(opts.remoteSessionId);
        this.status = this.activeTurns.size > 0 ? 'busy' : 'connected';
      };

      this.activeTurns.set(opts.remoteSessionId, {
        emit: opts.emit,
        requestApproval: opts.requestApproval,
        resolveDone: (stopReason) => {
          cleanup();
          resolve({ stopReason });
        },
        rejectDone: (err) => {
          cleanup();
          reject(err);
        },
      });

      client
        .request(
          'turn/start',
          {
            threadId: opts.remoteSessionId,
            input: [{ type: 'text', text: opts.prompt }],
            effort: opts.reasoningEffort || undefined,
          },
          30000,
        )
        .catch((err: unknown) => {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        });
    });
  }

  async cancelTurn(remoteSessionId: string): Promise<void> {
    if (!this.client?.isAlive) return;
    try {
      await this.client.request('turn/interrupt', { threadId: remoteSessionId }, 5000);
    } catch {
      // ignore
    }
  }

  async dispose(): Promise<void> {
    this.activeTurns.clear();
    this.knownThreads.clear();
    if (this.client) {
      await this.client.close();
      this.client = null;
    }
    this.initialized = false;
    this.status = 'available';
  }
}
