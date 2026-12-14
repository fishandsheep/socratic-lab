import { randomUUID } from 'node:crypto';
import type {
  ActiveTurnSnapshot,
  AgentDescriptor,
  AgentId,
  ApprovalRequest,
  LabEnvironmentState,
  Locale,
  MessageRecord,
  StreamEvent,
  ToolCallRecord,
  UsageInfo,
} from '../../shared/types.js';
import { formatTurnPrompt, parseSkillMapFromMarkdown } from '../../shared/socratic.js';
import type { LearningStore } from '../db.js';
import { createAntigravityAdapter } from './antigravity.js';
import { createOpenCodeAdapter } from './opencode.js';
import { CodexAppServerAdapter } from './codex.js';
import type { AgentAdapter } from './types.js';

type StreamSubscriber = (event: StreamEvent) => void;

interface PendingApprovalEntry {
  request: ApprovalRequest;
  resolve: (optionId: string) => void;
}

interface LiveTurnState {
  messageId: string;
  content: string;
  thinking: string;
  toolCalls: Map<string, ToolCallRecord>;
  usage: UsageInfo | null;
  statusDetail: string | null;
}

export class AgentOrchestrator {
  private readonly adapters = new Map<AgentId, AgentAdapter>();
  private readonly subscribers = new Map<string, Set<StreamSubscriber>>();
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>();
  private readonly activeTurns = new Map<string, LiveTurnState>();
  private readonly primedRemoteSessions = new Set<string>();
  private readonly store: LearningStore;
  private readonly workspaceCwd: string;

  constructor(store: LearningStore, workspaceCwd: string, customAdapters?: AgentAdapter[]) {
    this.store = store;
    this.workspaceCwd = workspaceCwd;
    const list = customAdapters ?? [
      createAntigravityAdapter(),
      createOpenCodeAdapter(),
      new CodexAppServerAdapter(),
    ];
    for (const adapter of list) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  getAdapter(id: AgentId): AgentAdapter {
    const adapter = this.adapters.get(id);
    if (!adapter) {
      throw new Error(`Unknown agent adapter: ${id}`);
    }
    return adapter;
  }

  async listAgents(): Promise<AgentDescriptor[]> {
    return Promise.all(
      Array.from(this.adapters.values()).map((a) => a.describe()),
    );
  }

  async probeAgent(id: AgentId): Promise<AgentDescriptor> {
    const adapter = this.getAdapter(id);
    if (adapter.probeModels) {
      await adapter.probeModels(this.workspaceCwd);
    }
    return adapter.describe();
  }

  getActiveTurn(sessionId: string): ActiveTurnSnapshot | null {
    const state = this.activeTurns.get(sessionId);
    if (!state) return null;
    return {
      messageId: state.messageId,
      content: state.content,
      thinking: state.thinking,
      toolCalls: Array.from(state.toolCalls.values()),
      usage: state.usage,
      statusDetail: state.statusDetail,
    };
  }

  subscribe(sessionId: string, listener: StreamSubscriber): () => void {
    let set = this.subscribers.get(sessionId);
    if (!set) {
      set = new Set();
      this.subscribers.set(sessionId, set);
    }
    set.add(listener);

    // Replay in-flight streaming state on reconnect / refresh
    const snapshot = this.getActiveTurn(sessionId);
    if (snapshot) {
      listener({ type: 'turn_snapshot', snapshot });
    }

    // Replay any pending approval requests for this session
    for (const entry of this.pendingApprovals.values()) {
      if (entry.request.sessionId === sessionId) {
        listener({ type: 'approval_required', approval: entry.request });
      }
    }

    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        this.subscribers.delete(sessionId);
      }
    };
  }

  private emit(sessionId: string, event: StreamEvent): void {
    const set = this.subscribers.get(sessionId);
    if (!set) return;
    for (const listener of set) {
      try {
        listener(event);
      } catch {
        // Ignore subscriber write errors
      }
    }
  }

  isRunning(sessionId: string): boolean {
    return this.activeTurns.has(sessionId);
  }

  getPendingApprovals(sessionId: string): ApprovalRequest[] {
    const out: ApprovalRequest[] = [];
    for (const entry of this.pendingApprovals.values()) {
      if (entry.request.sessionId === sessionId) {
        out.push(entry.request);
      }
    }
    return out;
  }

  resolveApproval(approvalId: string, optionId: string): boolean {
    const entry = this.pendingApprovals.get(approvalId);
    if (!entry) return false;
    this.pendingApprovals.delete(approvalId);
    entry.resolve(optionId);
    this.emit(entry.request.sessionId, {
      type: 'approval_resolved',
      approvalId,
      decision: optionId,
    });
    return true;
  }

  async cancelSessionTurn(sessionId: string): Promise<void> {
    const session = this.store.getSession(sessionId);
    if (!session || !session.remoteSessionId) return;

    // Cancel any pending approvals for this session
    for (const [aid, entry] of this.pendingApprovals) {
      if (entry.request.sessionId === sessionId) {
        this.pendingApprovals.delete(aid);
        entry.resolve('__cancelled__');
        this.emit(sessionId, {
          type: 'approval_resolved',
          approvalId: aid,
          decision: '__cancelled__',
        });
      }
    }

    const adapter = this.getAdapter(session.agentId);
    await adapter.cancelTurn(session.remoteSessionId);
  }

  async sendUserMessage(input: {
    sessionId: string;
    content: string;
    terminalContext?: string | null;
    labEnv?: LabEnvironmentState | null;
    locale?: Locale;
  }): Promise<{ userMessage: MessageRecord; assistantMessageId: string }> {
    const session = this.store.getSession(input.sessionId);
    if (!session) {
      throw new Error('Session not found');
    }
    if (this.activeTurns.has(session.id)) {
      throw new Error('An agent turn is already running for this session.');
    }

    const priorMessages = this.store.listMessages(session.id);

    // Auto-title session from the first user prompt if still default
    if (
      priorMessages.length === 0 &&
      (session.title === 'New Learning Session' || !session.topic)
    ) {
      const compactTitle = input.content.trim().replace(/\s+/g, ' ').slice(0, 64);
      this.store.updateSession(session.id, {
        title: compactTitle || session.title,
        topic: session.topic || compactTitle,
      });
    }

    const userMessage = this.store.addMessage({
      sessionId: session.id,
      role: 'user',
      content: input.content.trim(),
      terminalContext: input.terminalContext ?? null,
    });

    const assistantMessageId = randomUUID();
    this.activeTurns.set(session.id, {
      messageId: assistantMessageId,
      content: '',
      thinking: '',
      toolCalls: new Map(),
      usage: null,
      statusDetail: `Connecting to ${session.agentId}...`,
    });

    // Run turn asynchronously so POST returns quickly while SSE streams live events
    void this.runTurnAsync({
      sessionId: session.id,
      userText: input.content.trim(),
      terminalContext: input.terminalContext ?? null,
      labEnv: input.labEnv ?? null,
      locale: input.locale ?? 'zh',
      priorMessages,
      assistantMessageId,
    });

    return { userMessage, assistantMessageId };
  }

  private async runTurnAsync(params: {
    sessionId: string;
    userText: string;
    terminalContext: string | null;
    labEnv: LabEnvironmentState | null;
    locale: Locale;
    priorMessages: MessageRecord[];
    assistantMessageId: string;
  }): Promise<void> {
    const { sessionId, assistantMessageId } = params;
    const session = this.store.getSession(sessionId);
    const liveState = this.activeTurns.get(sessionId);
    if (!session || !liveState) {
      this.activeTurns.delete(sessionId);
      return;
    }

    const adapter = this.getAdapter(session.agentId);

    this.emit(sessionId, { type: 'status', status: 'busy', detail: liveState.statusDetail ?? undefined });
    this.emit(sessionId, { type: 'turn_start', messageId: assistantMessageId });

    try {
      const started = await adapter.startSession({
        cwd: this.workspaceCwd,
        modelId: session.modelId,
        resumeRemoteSessionId: session.remoteSessionId,
      });

      const sessionChanged = started.remoteSessionId !== session.remoteSessionId;
      if (sessionChanged || (!session.modelId && started.currentModelId)) {
        this.store.updateSession(sessionId, {
          remoteSessionId: started.remoteSessionId,
          modelId: session.modelId ?? started.currentModelId ?? null,
        });
      }

      this.emit(sessionId, {
        type: 'session_info',
        remoteSessionId: started.remoteSessionId,
        models: started.models,
        currentModelId: session.modelId ?? started.currentModelId,
      });

      liveState.statusDetail = null;

      const remoteKey = `${session.agentId}:${started.remoteSessionId}`;
      const isFreshRemoteSession = !started.resumed || !this.primedRemoteSessions.has(remoteKey);
      const historyTranscript =
        !started.resumed && params.priorMessages.length > 0
          ? params.priorMessages.slice(-12).map((m) => ({
              role: m.role,
              content: m.content,
            }))
          : undefined;

      const promptText = formatTurnPrompt({
        userText: params.userText,
        terminalContext: params.terminalContext,
        labEnv: params.labEnv,
        tutorMode: session.tutorMode,
        locale: params.locale,
        includeSystemPreamble: isFreshRemoteSession,
        historyTranscript,
      });

      this.primedRemoteSessions.add(remoteKey);

      const turnResult = await adapter.sendTurn({
        remoteSessionId: started.remoteSessionId,
        prompt: promptText,
        modelId: session.modelId,
        emit: (ev) => {
          if (ev.type === 'text_delta') {
            liveState.content += ev.delta;
            this.emit(sessionId, {
              type: 'text_delta',
              messageId: assistantMessageId,
              delta: ev.delta,
            });
          } else if (ev.type === 'thinking_delta') {
            liveState.thinking += ev.delta;
            this.emit(sessionId, {
              type: 'thinking_delta',
              messageId: assistantMessageId,
              delta: ev.delta,
            });
          } else if (ev.type === 'tool_call') {
            const prev = liveState.toolCalls.get(ev.toolCall.id);
            const merged: ToolCallRecord = {
              id: ev.toolCall.id,
              title: ev.toolCall.title || prev?.title || 'Tool',
              kind: ev.toolCall.kind ?? prev?.kind,
              status: ev.toolCall.status,
              input: ev.toolCall.input ?? prev?.input,
              output: ev.toolCall.output ?? prev?.output,
            };
            liveState.toolCalls.set(merged.id, merged);
            this.emit(sessionId, {
              type: 'tool_call',
              messageId: assistantMessageId,
              toolCall: merged,
            });
          } else if (ev.type === 'usage') {
            liveState.usage = { ...(liveState.usage ?? {}), ...ev.usage };
            this.emit(sessionId, { type: 'usage', usage: liveState.usage });
          } else if (ev.type === 'session_info' && ev.title) {
            this.emit(sessionId, { type: 'session_info', title: ev.title });
          }
        },
        requestApproval: (reqInput) => {
          const approvalId = randomUUID();
          const approval: ApprovalRequest = {
            approvalId,
            sessionId,
            agentId: session.agentId,
            toolCallId: reqInput.toolCallId,
            title: reqInput.title,
            kind: reqInput.kind,
            description: reqInput.description,
            command: reqInput.command,
            rawInput: reqInput.rawInput,
            options: reqInput.options,
            createdAt: Date.now(),
          };

          return new Promise<string>((resolve) => {
            this.pendingApprovals.set(approvalId, { request: approval, resolve });
            this.emit(sessionId, { type: 'approval_required', approval });
          });
        },
      });

      const parsedSkillMap = parseSkillMapFromMarkdown(liveState.content, params.locale);
      if (parsedSkillMap) {
        this.store.updateSession(sessionId, { skillMap: parsedSkillMap });
        this.emit(sessionId, { type: 'skill_map', skillMap: parsedSkillMap });
      }

      const savedMessage = this.store.addMessage({
        id: assistantMessageId,
        sessionId,
        role: 'assistant',
        content: liveState.content || '(Agent returned no text output.)',
        thinking: liveState.thinking || null,
        toolCalls: Array.from(liveState.toolCalls.values()),
        usage: liveState.usage,
      });

      this.emit(sessionId, {
        type: 'turn_done',
        messageId: assistantMessageId,
        stopReason: turnResult.stopReason,
        message: savedMessage,
      });
      this.emit(sessionId, { type: 'status', status: 'connected' });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (liveState.content.trim()) {
        this.store.addMessage({
          id: assistantMessageId,
          sessionId,
          role: 'assistant',
          content: `${liveState.content}\n\n> [Stream interrupted: ${errMsg}]`,
          thinking: liveState.thinking || null,
          toolCalls: Array.from(liveState.toolCalls.values()),
          usage: liveState.usage,
        });
      }
      this.emit(sessionId, { type: 'error', message: errMsg, recoverable: true });
      this.emit(sessionId, { type: 'status', status: 'error', detail: errMsg });
    } finally {
      this.activeTurns.delete(sessionId);
    }
  }

  async dispose(): Promise<void> {
    for (const [aid, entry] of this.pendingApprovals) {
      entry.resolve('__cancelled__');
      this.pendingApprovals.delete(aid);
    }
    await Promise.all(Array.from(this.adapters.values()).map((a) => a.dispose()));
  }
}
