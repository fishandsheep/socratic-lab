import { randomUUID } from 'node:crypto';
import type {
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
import { formatTurnPrompt } from '../../shared/socratic.js';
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

export class AgentOrchestrator {
  private readonly adapters = new Map<AgentId, AgentAdapter>();
  private readonly subscribers = new Map<string, Set<StreamSubscriber>>();
  private readonly pendingApprovals = new Map<string, PendingApprovalEntry>();
  private readonly runningSessions = new Set<string>();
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

  subscribe(sessionId: string, listener: StreamSubscriber): () => void {
    let set = this.subscribers.get(sessionId);
    if (!set) {
      set = new Set();
      this.subscribers.set(sessionId, set);
    }
    set.add(listener);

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
    return this.runningSessions.has(sessionId);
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
    if (this.runningSessions.has(session.id)) {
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
    this.runningSessions.add(session.id);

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
    if (!session) {
      this.runningSessions.delete(sessionId);
      return;
    }

    const adapter = this.getAdapter(session.agentId);
    let textContent = '';
    let thinkingContent = '';
    const toolCallsMap = new Map<string, ToolCallRecord>();
    let latestUsage: UsageInfo | null = null;

    this.emit(sessionId, { type: 'status', status: 'busy', detail: `Connecting to ${session.agentId}...` });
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
            textContent += ev.delta;
            this.emit(sessionId, {
              type: 'text_delta',
              messageId: assistantMessageId,
              delta: ev.delta,
            });
          } else if (ev.type === 'thinking_delta') {
            thinkingContent += ev.delta;
            this.emit(sessionId, {
              type: 'thinking_delta',
              messageId: assistantMessageId,
              delta: ev.delta,
            });
          } else if (ev.type === 'tool_call') {
            const prev = toolCallsMap.get(ev.toolCall.id);
            const merged: ToolCallRecord = {
              id: ev.toolCall.id,
              title: ev.toolCall.title || prev?.title || 'Tool',
              kind: ev.toolCall.kind ?? prev?.kind,
              status: ev.toolCall.status,
              input: ev.toolCall.input ?? prev?.input,
              output: ev.toolCall.output ?? prev?.output,
            };
            toolCallsMap.set(merged.id, merged);
            this.emit(sessionId, {
              type: 'tool_call',
              messageId: assistantMessageId,
              toolCall: merged,
            });
          } else if (ev.type === 'usage') {
            latestUsage = { ...(latestUsage ?? {}), ...ev.usage };
            this.emit(sessionId, { type: 'usage', usage: latestUsage });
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

      const savedMessage = this.store.addMessage({
        id: assistantMessageId,
        sessionId,
        role: 'assistant',
        content: textContent || '(Agent returned no text output.)',
        thinking: thinkingContent || null,
        toolCalls: Array.from(toolCallsMap.values()),
        usage: latestUsage,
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
      if (textContent.trim()) {
        this.store.addMessage({
          id: assistantMessageId,
          sessionId,
          role: 'assistant',
          content: `${textContent}\n\n> [Stream interrupted: ${errMsg}]`,
          thinking: thinkingContent || null,
          toolCalls: Array.from(toolCallsMap.values()),
          usage: latestUsage,
        });
      }
      this.emit(sessionId, { type: 'error', message: errMsg, recoverable: true });
      this.emit(sessionId, { type: 'status', status: 'error', detail: errMsg });
    } finally {
      this.runningSessions.delete(sessionId);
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
