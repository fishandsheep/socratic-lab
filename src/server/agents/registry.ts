import { recommendTutor } from '../../shared/tutors/selection.js';
import { randomUUID } from 'node:crypto';
import type {
  ActiveTurnSnapshot,
  AgentDescriptor,
  AgentId,
  ApprovalRequest,
  LabEnvironmentState,
  LabRepairResponse,
  LabSetupResult,
  Locale,
  MessageRecord,
  StreamEvent,
  SuggestedTopicItem,
  ToolCallRecord,
  TutorSelection,
  UsageInfo,
} from '../../shared/types.js';
import {
  formatTurnPrompt,
  LEARNER_ROLE_PRESETS,
  parseLabSetupPlan,
  parseSkillMapFromMarkdown,
  parseTolerantJson,
  stripLabSetupBlocks,
} from '../../shared/socratic.js';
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
  private readonly primedRemoteModes = new Map<string, TutorSelection>();
  private readonly store: LearningStore;
  private readonly workspaceCwd: string;

  private readonly customAdapterFactory?: (id: AgentId) => AgentAdapter | null;

  constructor(
    store: LearningStore,
    workspaceCwd: string,
    customAdapters?: AgentAdapter[],
    customAdapterFactory?: (id: AgentId) => AgentAdapter | null,
  ) {
    this.store = store;
    this.workspaceCwd = workspaceCwd;
    this.customAdapterFactory = customAdapterFactory;
    const list = customAdapters ?? [
      createAntigravityAdapter(),
      createOpenCodeAdapter(),
      new CodexAppServerAdapter(),
    ];
    for (const adapter of list) {
      this.adapters.set(adapter.id, adapter);
    }
  }

  private createEphemeralAdapter(id: AgentId): AgentAdapter {
    if (this.customAdapterFactory) {
      const created = this.customAdapterFactory(id);
      if (created) return created;
    }
    if (id === 'antigravity') return createAntigravityAdapter();
    if (id === 'opencode') return createOpenCodeAdapter();
    return new CodexAppServerAdapter();
  }

  /**
   * Runs an isolated, short-lived subprocess agent to diagnose a failed Unkernel
   * auto-setup without touching or blocking the learner's main chat session.
   */
  async repairLabSetup(input: {
    agentId: AgentId;
    modelId?: string | null;
    locale: Locale;
    failed: LabSetupResult;
    labEnv?: LabEnvironmentState | null;
  }): Promise<LabRepairResponse> {
    const isZh = input.locale === 'zh';
    const fallbackImpact = isZh
      ? '右侧终端暂未安装该主题所需的额外工具，涉及这些命令的实操实验将暂时无法直接运行；但你可以继续与左侧导师进行概念问答，或点击「重置磁盘」清空旧缓存后重试。'
      : 'The requested packages are not installed in the Practice Lab terminal, so commands depending on them will not run yet. You can still continue Socratic Q&A or click "Reset Disk" to free space and retry.';

    const helper = this.createEphemeralAdapter(input.agentId);
    try {
      const desc = await helper.describe();
      if (!desc.installed) {
        return {
          diagnosis: isZh
            ? `当前 Agent (${desc.name}) 未在本机安装，无法启动后台修复子进程。`
            : `Agent (${desc.name}) is not installed locally, so background repair could not run.`,
          impact: fallbackImpact,
          suggestion: isZh
            ? '请检查终端错误信息，或点击终端顶部「重置磁盘」按钮释放空间。'
            : 'Check the terminal error details or click "Reset Disk" in Practice Lab.',
          canRetry: false,
          retryPlan: null,
        };
      }

      const started = await helper.startSession({
        cwd: this.workspaceCwd,
        modelId: input.modelId ?? null,
        reasoningEffort: null,
      });

      const failed = input.failed;
      const details = [
        `packages: ${failed.plan.packages.join(', ') || '(none)'}`,
        `commands: ${(failed.plan.commands ?? []).join(' && ') || '(none)'}`,
        failed.exitCode !== undefined ? `exitCode: ${failed.exitCode}` : null,
        failed.stderr ? `stderr:\n${failed.stderr.slice(-2000)}` : null,
        failed.stdout ? `stdout:\n${failed.stdout.slice(-1000)}` : null,
        failed.error && !failed.stderr ? `error: ${failed.error}` : null,
        failed.diskFree ? `disk (df -h):\n${failed.diskFree}` : null,
        input.labEnv?.installedTools?.length
          ? `already_installed: ${input.labEnv.installedTools.join(', ')}`
          : null,
      ]
        .filter(Boolean)
        .join('\n');

      const prompt = [
        'You are an isolated background repair helper for Socratic Lab (in-browser Alpine Linux 3.24 aarch64 VM with a compact persistent disk).',
        isZh
          ? '请用简洁清晰的简体中文填写 JSON 字段。'
          : 'Write all human-readable JSON fields in concise English.',
        'Diagnose why automatic environment provisioning failed and decide whether a corrected lightweight Alpine `apk` retryPlan can fix it.',
        'Rules:',
        '- If the failure is ENOSPC / disk full, only set canRetry=true if a MUCH lighter package exists (e.g. `tcc` + `musl-dev` instead of `gcc` + `gdb`) or clean temporary files; otherwise set canRetry=false and suggest clicking "Reset Disk".',
        '- If a Debian/Ubuntu package name was used (e.g. `sqlite3`, `dnsutils`, `net-tools`, `netcat`), replace it with the real Alpine package (`sqlite`, `bind-tools`, `iproute2`, `netcat-openbsd`) and set canRetry=true.',
        '- Output ONLY a valid JSON object matching this exact schema (no extra commentary):',
        '{"diagnosis":"...","impact":"...","suggestion":"...","canRetry":true,"retryPlan":{"packages":["..."],"commands":["..."],"note":"..."}}',
        '- Set retryPlan to null if canRetry is false.',
        '',
        'Failure diagnostics:',
        details,
      ].join('\n');

      let rawOutput = '';
      await helper.sendTurn({
        remoteSessionId: started.remoteSessionId,
        prompt,
        modelId: input.modelId ?? null,
        reasoningEffort: null,
        emit: (ev) => {
          if (ev.type === 'text_delta') rawOutput += ev.delta;
        },
        // Never request interactive host tool approvals from background repair subprocess
        requestApproval: async () => '__cancelled__',
      });

      return this.parseRepairResponse(rawOutput, failed, input.locale, fallbackImpact);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      return {
        diagnosis: isZh
          ? `后台修复子进程未能完成诊断：${errMsg}`
          : `Background repair subprocess failed: ${errMsg}`,
        impact: fallbackImpact,
        suggestion: isZh
          ? '你可以查看下方原始报错，或点击终端顶部「重置磁盘」后重试。'
          : 'Review the error details below or click "Reset Disk" in the terminal header.',
        canRetry: false,
        retryPlan: null,
      };
    } finally {
      await helper.dispose().catch(() => {});
    }
  }

  private parseRepairResponse(
    raw: string,
    failed: LabSetupResult,
    locale: Locale,
    fallbackImpact: string,
  ): LabRepairResponse {
    const isZh = locale === 'zh';
    const jsonMatch =
      /```(?:json)?\s*\n([\s\S]*?)```/i.exec(raw) ?? /(\{[\s\S]*\})/.exec(raw);
    if (jsonMatch) {
      try {
        const parsed = JSON.parse(jsonMatch[1].trim()) as {
          diagnosis?: unknown;
          impact?: unknown;
          suggestion?: unknown;
          canRetry?: unknown;
          retryPlan?: {
            packages?: unknown;
            commands?: unknown;
            note?: unknown;
          } | null;
        };
        let retryPlan: LabRepairResponse['retryPlan'] = null;
        if (parsed.canRetry && parsed.retryPlan && typeof parsed.retryPlan === 'object') {
          const synthetic = `\`\`\`lab-setup\n${JSON.stringify(parsed.retryPlan)}\n\`\`\``;
          retryPlan = parseLabSetupPlan(synthetic);
        }
        return {
          diagnosis:
            typeof parsed.diagnosis === 'string' && parsed.diagnosis.trim()
              ? parsed.diagnosis.trim()
              : failed.error || (isZh ? '终端环境初始化失败' : 'Environment setup failed'),
          impact:
            typeof parsed.impact === 'string' && parsed.impact.trim()
              ? parsed.impact.trim()
              : fallbackImpact,
          suggestion:
            typeof parsed.suggestion === 'string' && parsed.suggestion.trim()
              ? parsed.suggestion.trim()
              : isZh
                ? '可尝试点击终端顶部的「重置磁盘」按钮后重试。'
                : 'Try clicking "Reset Disk" in the Practice Lab header and retrying.',
          canRetry: Boolean(parsed.canRetry && retryPlan),
          retryPlan,
        };
      } catch {
        // Fall through to lab-setup block / raw text fallback
      }
    }

    const fallbackPlan = parseLabSetupPlan(raw);
    return {
      diagnosis:
        raw.trim().slice(0, 320) ||
        failed.error ||
        (isZh ? '终端依赖安装返回非零退出码。' : 'Package installation exited with an error.'),
      impact: fallbackImpact,
      suggestion: isZh
        ? '可尝试点击终端顶部「重置磁盘」清空旧缓存，或继续纯问答学习。'
        : 'Try clicking "Reset Disk" to clear cached files, or continue with Q&A.',
      canRetry: Boolean(fallbackPlan),
      retryPlan: fallbackPlan,
    };
  }

  /**
   * Generates a fresh batch of focused single-concept starter topics using an
   * isolated short-lived agent subprocess (never touches main chat sessions).
   */
  async suggestStarterTopics(input: {
    agentId: AgentId;
    modelId?: string | null;
    locale: Locale;
    excludeTitles?: string[];
    focusDomain?: string | null;
  }): Promise<SuggestedTopicItem[]> {
    const isZh = input.locale === 'zh';
    const helper = this.createEphemeralAdapter(input.agentId);
    try {
      const desc = await helper.describe();
      if (!desc.installed) {
        throw new Error(
          isZh
            ? `当前 Agent (${desc.name}) 未在本机安装，无法刷新主题。`
            : `Agent (${desc.name}) is not installed locally, so topics could not be refreshed.`,
        );
      }

      const started = await helper.startSession({
        cwd: this.workspaceCwd,
        modelId: input.modelId ?? null,
        reasoningEffort: null,
      });

      const profile = this.store.getUserProfile();
      const roleMeta = LEARNER_ROLE_PRESETS.find((r) => r.id === profile.learnerRole);
      const recentTopics = this.store
        .listSessions()
        .slice(0, 15)
        .map((s) => (s.topic || s.title).trim())
        .filter(Boolean);
      const excludeList = Array.from(
        new Set([...(input.excludeTitles ?? []).map((t) => t.trim()).filter(Boolean), ...recentTopics]),
      ).slice(0, 28);
      const focusDomain = input.focusDomain?.trim().slice(0, 80) || '';

      const prompt = [
        'You are a curriculum curator for Socratic Lab (a Socratic technical learning workbench with an in-browser Alpine Linux terminal).',
        isZh
          ? '请生成 8 个「聚焦单个概念点」的全新学习主题，全部字段使用清晰自然的简体中文。'
          : 'Generate 8 fresh, focused single-concept learning topics in clear, concise English.',
        'Strict granularity rules:',
        '- Each topic MUST be ONE atomic, tightly scoped concept learnable in 10–15 minutes (e.g., "TCP 三次握手为什么是三次" or "TLS 证书链与 CA 信任", NOT a huge chapter like "计算机网络全套" or "HTTPS、TLS与密码学").',
        '- Keep diversity across sub-areas unless a specific focus domain is requested.',
        focusDomain
          ? `- REQUIRED focus domain / keyword: "${focusDomain}" — all 8 concepts should revolve around this area while remaining atomic and distinct.`
          : '- Cover varied computer science, systems, programming, networking, database, security, or AI engineering concepts.',
        `- Tailor difficulty and framing to the learner profile: ${roleMeta ? `${roleMeta.label[input.locale]} (${roleMeta.promptDirective})` : profile.learnerRole}.`,
        excludeList.length > 0
          ? `- Do NOT repeat or closely duplicate any of these already-shown or learned topics: ${excludeList.join(' | ')}`
          : '',
        '- Output ONLY a valid JSON array of 8 objects with this exact schema (no markdown commentary outside JSON):',
        '[{"recommendedTutor":"socrates or feynman","id":"slug-id","tag":"简短分类","title":"聚焦概念标题","description":"一句话说明聚焦点与收获（<=36字）","prompt":"我想学习一个聚焦概念：..."}]',
      ]
        .filter(Boolean)
        .join('\n');

      let rawOutput = '';
      await helper.sendTurn({
        remoteSessionId: started.remoteSessionId,
        prompt,
        modelId: input.modelId ?? null,
        reasoningEffort: null,
        emit: (ev) => {
          if (ev.type === 'text_delta') rawOutput += ev.delta;
        },
        requestApproval: async () => '__cancelled__',
      });

      const parsed = this.parseSuggestedTopics(rawOutput, input.locale);
      if (parsed.length === 0) {
        throw new Error(
          isZh
            ? 'AI 返回的主题格式无效，已保留当前主题列表。'
            : 'AI returned an invalid topic format; kept current topics.',
        );
      }
      return parsed;
    } finally {
      await helper.dispose().catch(() => {});
    }
  }

  private parseSuggestedTopics(raw: string, locale: Locale): SuggestedTopicItem[] {
    const parsed = parseTolerantJson(raw);

    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { topics?: unknown }).topics)
        ? ((parsed as { topics: unknown[] }).topics)
        : null;
    if (!list) return [];

    const seenTitles = new Set<string>();
    const seenIds = new Set<string>();
    const out: SuggestedTopicItem[] = [];

    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 72) : '';
      if (!title) continue;
      const key = title.toLowerCase();
      if (seenTitles.has(key)) continue;
      seenTitles.add(key);

      const rawId =
        typeof rec.id === 'string'
          ? rec.id
              .trim()
              .replace(/[^a-zA-Z0-9_-]/g, '-')
              .replace(/-{2,}/g, '-')
              .replace(/^-+|-+$/g, '')
              .slice(0, 40)
          : '';
      const baseId = rawId || `ai-topic-${Date.now().toString(36)}-${i}`;
      let id = baseId;
      let suffix = 2;
      while (seenIds.has(id)) {
        id = `${baseId.slice(0, 34)}-${suffix++}`;
      }
      seenIds.add(id);

      const tag =
        typeof rec.tag === 'string' && rec.tag.trim()
          ? rec.tag.trim().slice(0, 24)
          : locale === 'zh'
            ? '概念点'
            : 'Concept';
      const description =
        typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim().slice(0, 140)
          : '';
      const prompt =
        typeof rec.prompt === 'string' && rec.prompt.trim()
          ? rec.prompt.trim().slice(0, 280)
          : locale === 'zh'
            ? `我想学习一个聚焦概念：${title}。`
            : `I want to learn one focused concept: ${title}.`;

      const recommendedTutor = rec.recommendedTutor === 'socrates' || rec.recommendedTutor === 'feynman'
        ? rec.recommendedTutor : undefined;
      out.push({ id, tag, title, description, prompt, recommendedTutor });
      if (out.length >= 8) break;
    }

    return out;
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

  async probeAgent(
    id: AgentId,
    modelId?: string | null,
    forceRefresh = false,
  ): Promise<{
    agent: AgentDescriptor;
    modelId?: string | null;
    effortOptions: NonNullable<AgentDescriptor['effortOptions']>;
    defaultEffort?: string;
  }> {
    const adapter = this.getAdapter(id);
    let probed:
      | {
          effortOptions?: AgentDescriptor['effortOptions'];
          defaultEffort?: string;
        }
      | undefined;
    if (adapter.probeModels) {
      probed = await adapter.probeModels(this.workspaceCwd, modelId, forceRefresh);
    }
    const agent = await adapter.describe();
    return {
      agent,
      modelId: modelId ?? agent.defaultModelId ?? null,
      effortOptions: probed?.effortOptions ?? agent.effortOptions ?? [],
      defaultEffort: probed?.defaultEffort ?? agent.defaultEffort,
    };
  }

  getActiveTurn(sessionId: string): ActiveTurnSnapshot | null {
    const state = this.activeTurns.get(sessionId);
    if (!state) return null;
    return {
      tutorId: this.store.getSession(sessionId)?.activeTutorId ?? undefined,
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
    edit?: { messageId: string; lastId: string };
    sessionId: string;
    content: string;
    terminalContext?: string | null;
    labEnv?: LabEnvironmentState | null;
    locale?: Locale;
    isConceptEntry?: boolean;
  }): Promise<{ userMessage: MessageRecord; assistantMessageId: string }> {
    const session = this.store.getSession(input.sessionId);
    if (!session) {
      throw new Error('Session not found');
    }
    if (this.activeTurns.has(session.id)) {
      throw new Error('An agent turn is already running for this session.');
    }

    let priorMessages = this.store.listMessages(session.id);
    if (input.edit) {
      const index = priorMessages.findIndex(m => m.id === input.edit!.messageId && m.role === 'user');
      if (index < 0) throw new Error('User message not found');
      if (priorMessages.at(-1)?.id !== input.edit.lastId) throw new Error('Conversation changed');
      priorMessages = priorMessages.slice(0, index);
    }
    if (!session.activeTutorId && !input.edit) {
      const activeTutorId = recommendTutor(input.content, this.store.getUserProfile().learnerRole);
      const choice = { activeTutorId, tutorSelectionReason: 'intent' };
      this.store.updateSession(session.id, choice);
      this.emit(session.id, { type: 'session_info', ...choice });
    }
    const hasPriorAssistantReply = priorMessages.some((m) => m.role === 'assistant');

    // Auto-title session from the first user prompt if still default
    if (
      !input.edit && priorMessages.length === 0 &&
      (session.title === 'New Learning Session' || !session.topic)
    ) {
      const compactTitle = input.content.trim().replace(/\s+/g, ' ').slice(0, 64);
      this.store.updateSession(session.id, {
        title: compactTitle || session.title,
        topic: session.topic || compactTitle,
      });
    } else if (!input.edit && hasPriorAssistantReply && !session.depthConfirmed) {
      // Learner replied after an assistant turn (either via depth card or directly) -> lock in depth
      this.store.updateSession(session.id, { depthConfirmed: true });
    }

    let userMessage: MessageRecord;
    if (input.edit) {
      let skillMap = null;
      for (let i = priorMessages.length - 1; i >= 0 && !skillMap; i--) {
        const m = priorMessages[i];
        if (m.role === 'assistant') skillMap = parseSkillMapFromMarkdown(m.content, input.locale);
      }
      const tutor = session.tutorSelection === 'auto' && !priorMessages.length
        ? recommendTutor(input.content, this.store.getUserProfile().learnerRole) : undefined;
      userMessage = this.store.replaceUserTurn(session.id, input.edit, input.content.trim(), skillMap, tutor);
      this.emit(session.id, {
        type: 'history_edited', replacedId: input.edit.messageId, message: userMessage,
        session: this.store.getSession(session.id)!,
      });
    } else {
      userMessage = this.store.addMessage({
        sessionId: session.id, role: 'user', content: input.content.trim(),
        terminalContext: input.terminalContext ?? null,
      });
    }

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
      userText: userMessage.content,
      terminalContext: userMessage.terminalContext ?? null,
      labEnv: input.labEnv ?? null,
      locale: input.locale ?? 'zh',
      isConceptEntry: Boolean(input.isConceptEntry),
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
    isConceptEntry: boolean;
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
    const tutorId = session.activeTutorId ?? 'socrates';
    const selection = tutorId;
    this.emit(sessionId, { type: 'turn_start', tutorId, messageId: assistantMessageId });

    try {
      const started = await adapter.startSession({
        cwd: this.workspaceCwd,
        modelId: session.modelId,
        reasoningEffort: session.thinkingEnabled ? session.reasoningEffort : null,
        resumeRemoteSessionId: session.remoteSessionId,
      });

      const supports = (id: string) => started.effortOptions?.some(option => option.id === id);
      const fastEffort = session.agentId === 'opencode' && supports('low') ? 'low' : null;
      // Preserve the user's preferred level when thinking is temporarily off.
      const preferredEffort = session.reasoningEffort ?? fastEffort ?? started.currentEffort;
      const effectiveTurnEffort = session.thinkingEnabled
        ? session.reasoningEffort ?? fastEffort
        : supports('none') ? 'none' : fastEffort ?? session.reasoningEffort;

      const sessionChanged = started.remoteSessionId !== session.remoteSessionId;
      if (
        sessionChanged ||
        (!session.modelId && started.currentModelId) ||
        (!session.reasoningEffort && preferredEffort)
      ) {
        this.store.updateSession(sessionId, {
          remoteSessionId: started.remoteSessionId,
          modelId: session.modelId ?? started.currentModelId ?? null,
          reasoningEffort: preferredEffort ?? null,
        });
      }

      this.emit(sessionId, {
        type: 'session_info',
        remoteSessionId: started.remoteSessionId,
        models: started.models,
        currentModelId: session.modelId ?? started.currentModelId,
        effortOptions: started.effortOptions,
        currentEffort: preferredEffort,
      });

      liveState.statusDetail = null;

      const remoteKey = `${session.agentId}:${started.remoteSessionId}`;
      const primedMode = this.primedRemoteModes.get(remoteKey);
      const includeSystemPreamble = !started.resumed || primedMode !== selection;
      const historyTranscript =
        !started.resumed && params.priorMessages.length > 0
          ? params.priorMessages.slice(-12).map((m) => ({
              role: m.tutorId ?? m.role,
              content: m.content,
            }))
          : undefined;

      const profile = this.store.getUserProfile();
      const priorAssistantCount = params.priorMessages.filter((m) => m.role === 'assistant').length;
      const isFirstTurn = priorAssistantCount === 0;
      const hadDepthPicker = params.priorMessages.some(
        (m) => m.role === 'assistant' && /```depth-picker\b/i.test(m.content),
      );
      const qaTurn = isFirstTurn
        ? 0
        : hadDepthPicker
          ? priorAssistantCount
          : priorAssistantCount + 1;

      const promptText = formatTurnPrompt({
        userText: params.userText,
        terminalContext: params.terminalContext,
        labEnv: params.labEnv,
        selection,
        tutorMode: session.tutorMode,
        locale: params.locale,
        thinkingEnabled: session.thinkingEnabled,
        includeSystemPreamble,
        historyTranscript: historyTranscript && session.skillMap
          ? [{ role: 'skill_map', content: JSON.stringify(session.skillMap) }, ...historyTranscript]
          : historyTranscript,
        profile,
        learningDepth: session.learningDepth,
        depthConfirmed: session.depthConfirmed,
        qaTurn,
        isFirstTurn,
        isConceptEntry: params.isConceptEntry,
        sessionTopic: session.topic || session.title,
      });

      this.primedRemoteModes.set(remoteKey, selection);

      // ACP applies model and effort in startSession. Codex also needs them
      // on turn/start. Preserve overrides such as disabling thinking mid-session.
      const acp = session.agentId !== 'codex';
      const turnResult = await adapter.sendTurn({
        remoteSessionId: started.remoteSessionId,
        prompt: session.agentId === 'opencode'
          ? '[Learning chat] Answer the learner directly in one concise step. For conceptual questions, use existing knowledge; skip project inspection, planning and tool calls unless requested or needed.\n' + promptText
          : promptText,
        modelId: acp && started.currentModelId === session.modelId ? null : session.modelId,
        reasoningEffort: acp && started.currentEffort === effectiveTurnEffort ? null : effectiveTurnEffort,
        emit: (ev) => {
          if (ev.type === 'text_delta') {
            liveState.content += ev.delta;
            this.emit(sessionId, { type: 'text_delta', messageId: assistantMessageId, delta: ev.delta });
          } else if (ev.type === 'thinking_delta') {
            if (!session.thinkingEnabled) return;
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

      const labPlan = parseLabSetupPlan(liveState.content);
      if (labPlan) {
        this.emit(sessionId, { type: 'lab_setup', plan: labPlan });
      }
      const cleanContent = stripLabSetupBlocks(liveState.content);

      const parsedSkillMap = parseSkillMapFromMarkdown(cleanContent, params.locale);
      if (parsedSkillMap) {
        this.store.updateSession(sessionId, { skillMap: parsedSkillMap });
        this.emit(sessionId, { type: 'skill_map', skillMap: parsedSkillMap });
      }

      const savedMessage = this.store.addMessage({
        id: assistantMessageId,
        sessionId,
        role: 'assistant', tutorId,
        content: cleanContent || '(Agent returned no text output.)',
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
          role: 'assistant', tutorId,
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
