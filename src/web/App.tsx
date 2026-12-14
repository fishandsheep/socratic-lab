import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Languages,
  Menu,
  MessageSquare,
  TerminalSquare,
} from 'lucide-react';
import type {
  ActiveTurnSnapshot,
  AgentDescriptor,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  ApprovalRequest,
  AuthStatusResponse,
  LabEnvironmentState,
  LabPresetId,
  Locale,
  MessageRecord,
  SessionRecord,
  StreamEvent,
  TutorMode,
} from '../shared/types.js';
import { detectTopicPreset } from '../shared/socratic.js';
import { api, subscribeSessionEvents } from './api.js';
import { getInitialLocale, MESSAGES, saveLocale } from './i18n.js';
import { buildMarkdownExport } from './utils/exportNotes.js';
import { AuthGate } from './components/AuthGate.js';
import { Sidebar } from './components/Sidebar.js';
import { TutorPane, type StreamingDraft } from './components/TutorPane.js';
import { TerminalLab, type TerminalLabHandle } from './components/TerminalLab.js';

const LAB_WIDTH_STORAGE_KEY = 'socratic-lab-terminal-width';
const DEFAULT_LAB_WIDTH = 520;
const MIN_LAB_WIDTH = 340;
const MAX_LAB_WIDTH = 860;
const SIDEBAR_WIDTH_PX = 256;
const MIN_TUTOR_WIDTH_PX = 360;

function clampLabWidth(candidate: number, viewportWidth?: number): number {
  const vw =
    viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
  const viewportMax = Math.max(
    MIN_LAB_WIDTH,
    Math.min(MAX_LAB_WIDTH, vw - SIDEBAR_WIDTH_PX - MIN_TUTOR_WIDTH_PX),
  );
  return Math.min(viewportMax, Math.max(MIN_LAB_WIDTH, candidate));
}

function loadInitialLabWidth(): number {
  if (typeof window === 'undefined') return DEFAULT_LAB_WIDTH;
  const raw = Number(window.localStorage.getItem(LAB_WIDTH_STORAGE_KEY));
  if (Number.isFinite(raw) && raw >= MIN_LAB_WIDTH) {
    return clampLabWidth(raw);
  }
  return clampLabWidth(DEFAULT_LAB_WIDTH);
}

export function App() {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const t = MESSAGES[locale];

  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [agents, setAgents] = useState<AgentDescriptor[]>([]);
  const [probingAgentId, setProbingAgentId] = useState<AgentId | null>(null);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessageRecord[]>([]);
  const [streaming, setStreaming] = useState<StreamingDraft | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState<ApprovalRequest[]>([]);
  const [agentLiveStatus, setAgentLiveStatus] = useState<AgentStatusState>('available');
  const [agentStatusDetail, setAgentStatusDetail] = useState<string | null>(null);
  const [sessionModels, setSessionModels] = useState<Record<string, AgentModelOption[]>>({});
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [draftInput, setDraftInput] = useState('');
  const [attachedTerminalOutput, setAttachedTerminalOutput] = useState<string | null>(null);
  const [autoAttachTerminal, setAutoAttachTerminal] = useState(true);
  const [terminalLineCount, setTerminalLineCount] = useState(0);
  const [lastRunCommand, setLastRunCommand] = useState<string | null>(null);
  const [suggestedPreset, setSuggestedPreset] = useState<LabPresetId | null>(null);
  const [labEnv, setLabEnv] = useState<LabEnvironmentState>({
    distro: 'alpine',
    ready: false,
    installedTools: [],
    activePresets: [],
    apkMirrorReady: false,
  });

  // Layout controls + resizable desktop split pane
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<'tutor' | 'terminal'>('tutor');
  const [desktopLabOpen, setDesktopLabOpen] = useState(true);
  const [desktopLabWidth, setDesktopLabWidth] = useState<number>(loadInitialLabWidth);
  const [resizingLab, setResizingLab] = useState(false);

  const terminalRef = useRef<TerminalLabHandle | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const localeRef = useRef<Locale>(locale);
  const probedAgentsRef = useRef(new Set<AgentId>());
  activeSessionIdRef.current = activeSessionId;
  localeRef.current = locale;

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;

  const handleToggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'zh' ? 'en' : 'zh';
      saveLocale(next);
      return next;
    });
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const auth = await api.getAuthStatus();
      setAuthStatus(auth);
      if (!auth.authenticated) return;

      const [{ agents: agentList }, { sessions: sessionList }] = await Promise.all([
        api.listAgents(),
        api.listSessions(),
      ]);
      setAgents(agentList);

      if (sessionList.length > 0) {
        setSessions(sessionList);
        setActiveSessionId((prev) => prev ?? sessionList[0].id);
      } else {
        const preferredAgent =
          agentList.find((a) => a.installed)?.id ?? 'antigravity';
        const { session } = await api.createSession({
          agentId: preferredAgent,
          tutorMode: 'socratic',
        });
        setSessions([session]);
        setActiveSessionId(session.id);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load workspace');
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  // Pre-turn model discovery for the currently selected installed agent
  useEffect(() => {
    if (!authStatus?.authenticated || !activeSession) return;
    const agentId = activeSession.agentId;
    const desc = agents.find((a) => a.id === agentId);
    if (!desc || !desc.installed || desc.protocol !== 'acp') return;
    if (desc.models.length > 0 || probedAgentsRef.current.has(agentId)) return;

    probedAgentsRef.current.add(agentId);
    setProbingAgentId(agentId);

    void api
      .probeAgent(agentId)
      .then(({ agent }) => {
        setAgents((prev) => prev.map((a) => (a.id === agent.id ? agent : a)));
      })
      .catch(() => {
        // Non-fatal: user can still send messages normally
      })
      .finally(() => {
        setProbingAgentId((curr) => (curr === agentId ? null : curr));
      });
  }, [activeSession, agents, authStatus?.authenticated]);

  // Desktop split-pane mouse drag resize + viewport clamp
  useEffect(() => {
    function handleWindowResize() {
      setDesktopLabWidth((prev) => clampLabWidth(prev, window.innerWidth));
    }
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  useEffect(() => {
    if (!resizingLab) return;

    function handleMouseMove(e: MouseEvent) {
      setDesktopLabWidth(clampLabWidth(window.innerWidth - e.clientX, window.innerWidth));
    }

    function handleMouseUp() {
      setResizingLab(false);
    }

    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [resizingLab]);

  useEffect(() => {
    if (!resizingLab && typeof window !== 'undefined') {
      window.localStorage.setItem(LAB_WIDTH_STORAGE_KEY, String(desktopLabWidth));
    }
  }, [desktopLabWidth, resizingLab]);

  // Hydrate selected session FIRST, then open SSE stream (eliminates stale overwrite race)
  useEffect(() => {
    if (!authStatus?.authenticated || !activeSessionId) return;

    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    setStreaming(null);
    setPendingApprovals([]);
    setErrorBanner(null);
    setLastRunCommand(null);

    const applyTurnSnapshot = (snapshot: ActiveTurnSnapshot) => {
      setStreaming({
        messageId: snapshot.messageId,
        content: snapshot.content,
        thinking: snapshot.thinking,
        toolCalls: snapshot.toolCalls,
        usage: snapshot.usage,
      });
      setAgentStatusDetail(snapshot.statusDetail);
    };

    const connectSse = () => {
      if (cancelled) return;
      unsubscribe = subscribeSessionEvents(activeSessionId, (ev: StreamEvent) => {
        if (cancelled) return;
        if (ev.type === 'connected') {
          setAgentLiveStatus(ev.status);
        } else if (ev.type === 'status') {
          setAgentLiveStatus(ev.status);
          setAgentStatusDetail(ev.detail ?? null);
        } else if (ev.type === 'session_info') {
          if (ev.models && ev.models.length > 0) {
            setSessionModels((prev) => ({ ...prev, [activeSessionId]: ev.models! }));
          }
          if (ev.title || ev.currentModelId) {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === activeSessionId
                  ? {
                      ...s,
                      title: ev.title || s.title,
                      modelId: ev.currentModelId ?? s.modelId,
                    }
                  : s,
              ),
            );
          }
        } else if (ev.type === 'turn_start') {
          setStreaming({
            messageId: ev.messageId,
            content: '',
            thinking: '',
            toolCalls: [],
            usage: null,
          });
        } else if (ev.type === 'turn_snapshot') {
          applyTurnSnapshot(ev.snapshot);
        } else if (ev.type === 'text_delta') {
          setStreaming((prev) =>
            prev
              ? { ...prev, content: prev.content + ev.delta }
              : {
                  messageId: ev.messageId,
                  content: ev.delta,
                  thinking: '',
                  toolCalls: [],
                  usage: null,
                },
          );
        } else if (ev.type === 'thinking_delta') {
          setStreaming((prev) =>
            prev
              ? { ...prev, thinking: prev.thinking + ev.delta }
              : {
                  messageId: ev.messageId,
                  content: '',
                  thinking: ev.delta,
                  toolCalls: [],
                  usage: null,
                },
          );
        } else if (ev.type === 'tool_call') {
          setStreaming((prev) => {
            const base = prev ?? {
              messageId: ev.messageId,
              content: '',
              thinking: '',
              toolCalls: [],
              usage: null,
            };
            const idx = base.toolCalls.findIndex((t) => t.id === ev.toolCall.id);
            const nextList =
              idx === -1
                ? [...base.toolCalls, ev.toolCall]
                : base.toolCalls.map((t, i) => (i === idx ? ev.toolCall : t));
            return { ...base, toolCalls: nextList };
          });
        } else if (ev.type === 'usage') {
          setStreaming((prev) => (prev ? { ...prev, usage: ev.usage } : prev));
        } else if (ev.type === 'skill_map') {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSessionId ? { ...s, skillMap: ev.skillMap } : s,
            ),
          );
        } else if (ev.type === 'approval_required') {
          setPendingApprovals((prev) =>
            prev.some((a) => a.approvalId === ev.approval.approvalId)
              ? prev
              : [...prev, ev.approval],
          );
        } else if (ev.type === 'approval_resolved') {
          setPendingApprovals((prev) =>
            prev.filter((a) => a.approvalId !== ev.approvalId),
          );
        } else if (ev.type === 'turn_done') {
          setStreaming(null);
          setAgentStatusDetail(null);
          setMessages((prev) =>
            prev.some((m) => m.id === ev.message.id) ? prev : [...prev, ev.message],
          );
          void api.listAgents().then((r) => setAgents(r.agents)).catch(() => {});
          void api.listSessions().then((r) => setSessions(r.sessions)).catch(() => {});
        } else if (ev.type === 'error') {
          setStreaming(null);
          setAgentStatusDetail(null);
          setErrorBanner(ev.message);
        }
      });
    };

    void api
      .getSession(activeSessionId)
      .then((res) => {
        if (cancelled) return;
        setMessages(res.messages);
        setPendingApprovals(res.pendingApprovals);
        setAgentLiveStatus(res.running ? 'busy' : 'available');
        if (res.activeTurn) {
          applyTurnSnapshot(res.activeTurn);
        }
        setSessions((prev) =>
          prev.map((s) => (s.id === res.session.id ? res.session : s)),
        );
        const detected = detectTopicPreset(`${res.session.title} ${res.session.topic}`);
        setSuggestedPreset(detected);
        connectSse();
      })
      .catch((err) => {
        if (!cancelled) {
          setErrorBanner(err instanceof Error ? err.message : 'Failed to load session');
          connectSse();
        }
      });

    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [activeSessionId, authStatus?.authenticated]);

  async function handleCreateSession() {
    try {
      const preferredAgent =
        activeSession?.agentId ?? agents.find((a) => a.installed)?.id ?? 'antigravity';
      const { session } = await api.createSession({
        agentId: preferredAgent,
        tutorMode: activeSession?.tutorMode ?? 'socratic',
      });
      setSessions((prev) => [session, ...prev]);
      setActiveSessionId(session.id);
      setMessages([]);
      setSuggestedPreset(null);
      setLastRunCommand(null);
      setMobileSidebarOpen(false);
      setMobileTab('tutor');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to create session');
    }
  }

  async function handleRenameSession(id: string, title: string) {
    try {
      const { session } = await api.updateSession(id, { title });
      setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to rename session');
    }
  }

  async function handleDeleteSession(id: string) {
    try {
      await api.deleteSession(id);
      const remaining = sessions.filter((s) => s.id !== id);
      setSessions(remaining);
      if (activeSessionId === id) {
        if (remaining.length > 0) {
          setActiveSessionId(remaining[0].id);
        } else {
          await handleCreateSession();
        }
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete session');
    }
  }

  async function handleUpdateSession(
    patch: Partial<{ agentId: AgentId; modelId: string | null; tutorMode: TutorMode }>,
  ) {
    if (!activeSessionId) return;
    const { session } = await api.updateSession(activeSessionId, patch);
    setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
  }

  const sendMessageInternal = useCallback(
    async (
      rawText: string,
      explicitTerminalContext?: string | null,
      forcePreset?: LabPresetId | null,
    ) => {
      const sid = activeSessionIdRef.current;
      if (!sid) return;
      const text = rawText.trim();
      if (!text) return;

      const detected = forcePreset ?? detectTopicPreset(text);
      if (detected) {
        setSuggestedPreset(detected);
      }

      let termContext = explicitTerminalContext ?? attachedTerminalOutput;
      if (!termContext && autoAttachTerminal && terminalRef.current) {
        const recent = terminalRef.current.getRecentOutput();
        if (recent) termContext = recent;
      }

      const currentLabEnv = terminalRef.current?.getEnvironment() ?? labEnv;

      setDraftInput('');
      setAttachedTerminalOutput(null);
      setLastRunCommand(null);
      setErrorBanner(null);

      try {
        const res = await api.sendMessage(sid, text, {
          terminalContext: termContext,
          labEnv: currentLabEnv,
          locale: localeRef.current,
        });
        setMessages((prev) => [...prev, res.userMessage]);
        if (res.session) {
          setSessions((prev) =>
            prev.map((s) => (s.id === res.session.id ? res.session : s)),
          );
        }
      } catch (err) {
        setDraftInput(text);
        setErrorBanner(err instanceof Error ? err.message : 'Failed to send message');
      }
    },
    [attachedTerminalOutput, autoAttachTerminal, labEnv],
  );

  function handlePickStarterTopic(prompt: string, preset: LabPresetId) {
    setSuggestedPreset(preset);
    if (terminalRef.current && !labEnv.activePresets.includes(preset)) {
      void terminalRef.current.installPreset(preset);
    }
    void sendMessageInternal(prompt, null, preset);
  }

  function handleInstallSuggestedPreset(preset: LabPresetId) {
    setDesktopLabOpen(true);
    void terminalRef.current?.installPreset(preset);
  }

  async function handleCancelTurn() {
    if (!activeSessionId) return;
    await api.cancelTurn(activeSessionId).catch(() => {});
  }

  async function handleResolveApproval(approvalId: string, optionId: string) {
    if (!activeSessionId) return;
    await api.resolveApproval(activeSessionId, approvalId, optionId);
  }

  function handleRunInTerminal(command: string) {
    setDesktopLabOpen(true);
    setMobileTab('terminal');
    setLastRunCommand(command);
    void terminalRef.current?.runCommand(command);
  }

  function handleSendLastRunOutput() {
    const out = terminalRef.current?.getRecentOutput() ?? '';
    const prompt =
      locale === 'zh'
        ? '我刚才在右侧终端运行了命令，请结合终端输出继续引导我。'
        : 'I just ran the command in the Practice Lab terminal. Please check my output and guide me next.';
    void sendMessageInternal(prompt, out || null);
  }

  function handleShareTerminalOutput(output: string) {
    if (!output.trim()) {
      setErrorBanner(t.labEmptyOutputError);
      return;
    }
    setAttachedTerminalOutput(output);
    setMobileTab('tutor');
    if (!draftInput.trim()) {
      setDraftInput(t.shareOutputDefaultPrompt);
    }
  }

  function handleExportNotes() {
    if (!activeSession || messages.length === 0) return;
    const md = buildMarkdownExport(activeSession, messages, locale);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = activeSession.title
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'socratic-notes';
    a.href = url;
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const handleGuestAskTutor = useCallback(
    (question: string, terminalOutput: string) => {
      setMobileTab('tutor');
      const finalQuestion =
        question ||
        (localeRef.current === 'zh'
          ? '请结合我刚刚在 Linux 终端里运行的命令和输出，用苏格拉底方式引导我分析。'
          : 'Please review what I just ran in the Linux terminal and ask me a Socratic follow-up.');
      void sendMessageInternal(finalQuestion, terminalOutput);
    },
    [sendMessageInternal],
  );

  async function handleLogout() {
    await api.logout();
    await bootstrap();
  }

  if (!authStatus) {
    return (
      <div className="flex h-full items-center justify-center bg-zinc-950 text-xs text-zinc-400">
        {t.connecting}
      </div>
    );
  }

  if (!authStatus.authenticated) {
    return (
      <AuthGate
        note={authStatus.remoteAccessNote}
        locale={locale}
        onToggleLocale={handleToggleLocale}
        onAuthenticated={bootstrap}
      />
    );
  }

  const currentAgentDesc = agents.find((a) => a.id === activeSession?.agentId);
  const availableModels =
    (activeSessionId ? sessionModels[activeSessionId] : undefined) ??
    currentAgentDesc?.models ??
    [];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-zinc-950">
      {/* Mobile Top Bar (< lg) */}
      <div className="flex items-center justify-between border-b border-zinc-800/90 bg-zinc-950 px-3 py-2 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="inline-flex items-center gap-2 rounded-lg p-1.5 text-zinc-300 hover:bg-zinc-900"
          aria-label="Open learning history"
        >
          <Menu className="h-4 w-4" />
          <span className="text-xs font-semibold text-zinc-100">{t.appName}</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleToggleLocale}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300"
          >
            <Languages className="h-3 w-3 text-amber-400" />
            {locale === 'zh' ? 'EN' : '中文'}
          </button>

          <div className="flex items-center rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setMobileTab('tutor')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                mobileTab === 'tutor'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              {t.tutorTab}
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('terminal')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium ${
                mobileTab === 'terminal'
                  ? 'bg-emerald-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <TerminalSquare className="h-3 w-3" />
              {t.terminalTab}
            </button>
          </div>
        </div>
      </div>

      {/* Main 3-Pane Body */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {/* Desktop Sidebar */}
        <div className="hidden w-64 shrink-0 lg:block">
          <Sidebar
            locale={locale}
            sessions={sessions}
            activeSessionId={activeSessionId}
            authRequired={authStatus.authRequired}
            onSelect={(id) => setActiveSessionId(id)}
            onCreate={() => void handleCreateSession()}
            onRename={(id, title) => void handleRenameSession(id, title)}
            onDelete={(id) => void handleDeleteSession(id)}
            onLogout={() => void handleLogout()}
          />
        </div>

        {/* Mobile Drawer Sidebar */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="w-72 max-w-[82vw] shadow-2xl">
              <Sidebar
                locale={locale}
                sessions={sessions}
                activeSessionId={activeSessionId}
                authRequired={authStatus.authRequired}
                onSelect={(id) => {
                  setActiveSessionId(id);
                  setMobileSidebarOpen(false);
                }}
                onCreate={() => void handleCreateSession()}
                onRename={(id, title) => void handleRenameSession(id, title)}
                onDelete={(id) => void handleDeleteSession(id)}
                onLogout={() => void handleLogout()}
                onCloseMobile={() => setMobileSidebarOpen(false)}
              />
            </div>
            <button
              type="button"
              className="flex-1 bg-black/60 backdrop-blur-xs"
              onClick={() => setMobileSidebarOpen(false)}
              aria-label="Close sidebar overlay"
            />
          </div>
        )}

        {/* Center Tutor Pane */}
        <div
          className={`relative min-h-0 min-w-0 flex-1 flex-col ${
            mobileTab === 'tutor' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <TutorPane
            locale={locale}
            onToggleLocale={handleToggleLocale}
            session={activeSession}
            messages={messages}
            streaming={streaming}
            pendingApprovals={pendingApprovals}
            agents={agents}
            availableModels={availableModels}
            probingModels={probingAgentId === activeSession?.agentId}
            agentLiveStatus={agentLiveStatus}
            agentStatusDetail={agentStatusDetail}
            errorBanner={errorBanner}
            draftInput={draftInput}
            attachedTerminalOutput={attachedTerminalOutput}
            autoAttachTerminal={autoAttachTerminal}
            terminalLineCount={terminalLineCount}
            labEnv={labEnv}
            suggestedPreset={suggestedPreset}
            lastRunCommand={lastRunCommand}
            onDraftInputChange={setDraftInput}
            onClearAttachedTerminal={() => setAttachedTerminalOutput(null)}
            onToggleAutoAttachTerminal={() => setAutoAttachTerminal((v) => !v)}
            onChangeAgent={(agentId) => void handleUpdateSession({ agentId, modelId: null })}
            onChangeModel={(modelId) => void handleUpdateSession({ modelId })}
            onChangeTutorMode={(tutorMode) => void handleUpdateSession({ tutorMode })}
            onSendMessage={(text) => void sendMessageInternal(text)}
            onPickStarterTopic={handlePickStarterTopic}
            onInstallSuggestedPreset={handleInstallSuggestedPreset}
            onSendLastRunOutput={handleSendLastRunOutput}
            onDismissLastRun={() => setLastRunCommand(null)}
            onCancelTurn={() => void handleCancelTurn()}
            onResolveApproval={handleResolveApproval}
            onRunInTerminal={handleRunInTerminal}
            onExportNotes={handleExportNotes}
            onDismissError={() => setErrorBanner(null)}
            desktopLabOpen={desktopLabOpen}
            onToggleDesktopLab={() => setDesktopLabOpen((v) => !v)}
          />
        </div>

        {/* Desktop Draggable Resize Handle */}
        {desktopLabOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            title={t.dragResizeHint}
            onMouseDown={() => setResizingLab(true)}
            className={`hidden w-1.5 shrink-0 cursor-col-resize bg-zinc-900 transition hover:bg-amber-500/60 lg:block ${
              resizingLab ? 'bg-amber-500/80' : ''
            }`}
          />
        )}

        {/* Right Unkernel Practice Lab (stays mounted so Linux never reboots on tab switch) */}
        <div
          style={desktopLabOpen ? { ['--lab-w' as string]: `${desktopLabWidth}px` } : undefined}
          className={`min-h-0 border-l border-zinc-800/90 ${
            mobileTab === 'terminal' ? 'flex w-full flex-1' : 'hidden'
          } ${desktopLabOpen ? 'lg:flex lg:w-[var(--lab-w)] lg:flex-none' : 'lg:hidden'}`}
        >
          <TerminalLab
            ref={terminalRef}
            locale={locale}
            visible={mobileTab === 'terminal' || desktopLabOpen}
            onShareOutput={handleShareTerminalOutput}
            onGuestAskTutor={handleGuestAskTutor}
            onEnvironmentChange={setLabEnv}
            onOutputLineCountChange={setTerminalLineCount}
          />
        </div>
      </div>
    </div>
  );
}
