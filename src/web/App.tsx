import type { TutorId, TutorSelection } from '../shared/types.js';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  Languages,
  Menu,
  MessageSquare,
  Moon,
  Sun,
  TerminalSquare,
  UserCog,
} from 'lucide-react';
import type {
  ActiveTurnSnapshot,
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  ApprovalRequest,
  AuthStatusResponse,
  LabEnvironmentState,
  LabRepairResponse,
  LabSetupPlan,
  LabSetupResult,
  LearningDepth,
  Locale,
  MessageRecord,
  NextConceptItem,
  SessionRecord,
  StreamEvent,
  SuggestedTopicItem,
  UserProfile,
  UserProfileInput,
  VoiceStatusResponse,
} from '../shared/types.js';
import {
  buildConceptFollowUpPrompt,
  buildDepthSelectionUserMessage,
  createDefaultUserProfile,
  mapStarterTopicsToItems,
} from '../shared/socratic.js';
import { api, subscribeSessionEvents } from './api.js';
import { getInitialLocale, MESSAGES, saveLocale } from './i18n.js';
import { applyTheme, getInitialTheme, type ThemeMode } from './theme.js';
import { buildMarkdownExport } from './utils/exportNotes.js';
import { useMobilePanes } from './utils/useMobilePanes.js';
import { useMobileVisualViewport } from './utils/mobileViewport.js';
import { AuthGate } from './components/AuthGate.js';
import { Sidebar } from './components/Sidebar.js';
import type { LabSetupBannerState, StreamingDraft } from './components/TutorPane.js';
import type { TerminalLabHandle } from './components/TerminalLab.js';
import { LabRepairModal } from './components/LabRepairModal.js';
import { ProfileModal } from './components/ProfileModal.js';
import { Tabs, TabsList, TabsTrigger } from './components/knowns/ui/tabs.js';
import { Sheet } from './components/knowns/ui/sheet.js';
import { showToast, ToastHost } from './components/ToastHost.js';

const TutorPane = lazy(async () => ({ default: (await import('./components/TutorPane.js')).TutorPane }));
const TerminalLab = lazy(async () => ({ default: (await import('./components/TerminalLab.js')).TerminalLab }));

const LAB_WIDTH_STORAGE_KEY = 'socratic-lab-terminal-width';
const SIDEBAR_OPEN_STORAGE_KEY = 'socratic-lab-sidebar-open';
const AI_TOPICS_STORAGE_KEY = 'socratic-lab-ai-topics';
const DEFAULT_LAB_WIDTH = 520;
const MIN_LAB_WIDTH = 340;
const MAX_LAB_WIDTH = 860;
const SIDEBAR_WIDTH_PX = 256;
const MIN_TUTOR_WIDTH_PX = 444;

function loadCachedAiTopics(): Partial<Record<Locale, SuggestedTopicItem[]>> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(AI_TOPICS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<Locale, SuggestedTopicItem[]>>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveCachedAiTopics(map: Partial<Record<Locale, SuggestedTopicItem[]>>): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AI_TOPICS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota issues
  }
}

function clampLabWidth(
  candidate: number,
  sidebarOpen: boolean,
  viewportWidth?: number,
): number {
  const vw =
    viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 1440);
  const sidebarW = sidebarOpen ? SIDEBAR_WIDTH_PX : 0;
  const viewportMax = Math.max(
    MIN_LAB_WIDTH,
    Math.min(MAX_LAB_WIDTH, vw - sidebarW - MIN_TUTOR_WIDTH_PX),
  );
  return Math.min(viewportMax, Math.max(MIN_LAB_WIDTH, candidate));
}

function loadInitialSidebarOpen(): boolean {
  if (typeof window === 'undefined') return true;
  const saved = window.localStorage.getItem(SIDEBAR_OPEN_STORAGE_KEY);
  return saved === 'false' ? false : true;
}

function loadInitialLabWidth(sidebarOpen: boolean): number {
  if (typeof window === 'undefined') return DEFAULT_LAB_WIDTH;
  const raw = Number(window.localStorage.getItem(LAB_WIDTH_STORAGE_KEY));
  if (Number.isFinite(raw) && raw >= MIN_LAB_WIDTH) {
    return clampLabWidth(raw, sidebarOpen);
  }
  return clampLabWidth(DEFAULT_LAB_WIDTH, sidebarOpen);
}

function replaceTranscriptTail(history: MessageRecord[], replacedId: string, message: MessageRecord) {
  const index = history.findIndex(m => m.id === replacedId);
  return index < 0 ? history : [...history.slice(0, index), message];
}

export function App() {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const t = MESSAGES[locale];
  const {
    isTouchMobile,
    isKeyboardOpen: isMobileKeyboardOpen,
    viewportHeight: mobileViewportHeight,
  } = useMobileVisualViewport();

  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: ThemeMode = prev === 'dark' ? 'light' : 'dark';
      applyTheme(next);
      return next;
    });
  }, []);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatusResponse | null>(null);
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
  const [sessionEfforts, setSessionEfforts] = useState<Record<string, AgentEffortOption[]>>({});
  const [modelEffortsMap, setModelEffortsMap] = useState<
    Record<string, { options: AgentEffortOption[]; defaultEffort?: string }>
  >({});
  const [labSetupNotice, setLabSetupNotice] = useState<LabSetupBannerState | null>(null);
  const [labFailureModal, setLabFailureModal] = useState<{
    repair: LabRepairResponse;
    failed: LabSetupResult;
  } | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Pending preferences used when activeSessionId === null (clean empty welcome screen)
  const [pendingAgentId, setPendingAgentId] = useState<AgentId>('antigravity');
  const [pendingModelId, setPendingModelId] = useState<string | null>(null);
  const [pendingEffort, setPendingEffort] = useState<string | null>(null);
  const [pendingThinkingEnabled, setPendingThinkingEnabled] = useState<boolean>(true);
  const [pendingLearningDepth, setPendingLearningDepth] = useState<LearningDepth>('medium');

  // Global learner profile & AI tutor persona + dynamic AI starter topics
  const [userProfile, setUserProfile] = useState<UserProfile>(createDefaultUserProfile);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [confirmingDepth, setConfirmingDepth] = useState(false);
  const confirmingDepthRef = useRef(false);
  const [aiTopicsByLocale, setAiTopicsByLocale] = useState<
    Partial<Record<Locale, SuggestedTopicItem[]>>
  >(loadCachedAiTopics);
  const [refreshingTopics, setRefreshingTopics] = useState(false);
  const [topicFocusDomain, setTopicFocusDomain] = useState('');

  const [draftInput, setDraftInput] = useState('');
  const [attachedTerminalOutput, setAttachedTerminalOutput] = useState<string | null>(null);
  // Default OFF: avoids flooding Tutor context with Alpine boot logs unless explicitly toggled or sent
  const [autoAttachTerminal, setAutoAttachTerminal] = useState(false);
  const [terminalLineCount, setTerminalLineCount] = useState(0);
  const [lastRunCommand, setLastRunCommand] = useState<string | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [labEnv, setLabEnv] = useState<LabEnvironmentState>({
    distro: 'alpine',
    ready: false,
    installedTools: [],
    apkMirrorReady: false,
  });

  // Layout controls + collapsible desktop left sidebar & resizable right lab pane
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { mobile, mobileTab, setMobileTab, paneEvents } = useMobilePanes(mobileSidebarOpen);
  const [desktopSidebarOpen, setDesktopSidebarOpen] = useState<boolean>(
    loadInitialSidebarOpen,
  );
  const [desktopLabOpen, setDesktopLabOpen] = useState(false);
  const [desktopLabWidth, setDesktopLabWidth] = useState<number>(() =>
    loadInitialLabWidth(loadInitialSidebarOpen()),
  );
  const [resizingLab, setResizingLab] = useState(false);

  const terminalRef = useRef<TerminalLabHandle | null>(null);
  const activeSessionIdRef = useRef<string | null>(null);
  const sessionsRef = useRef<SessionRecord[]>([]);
  const localeRef = useRef<Locale>(locale);
  const probedAgentsRef = useRef(new Set<AgentId>());
  const probedModelKeysRef = useRef(new Set<string>());
  const labNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const effectiveAgentIdRef = useRef<AgentId>('antigravity');
  const effectiveModelIdRef = useRef<string | null>(null);
  const desktopSidebarOpenRef = useRef(desktopSidebarOpen);
  activeSessionIdRef.current = activeSessionId;
  sessionsRef.current = sessions;
  localeRef.current = locale;
  desktopSidebarOpenRef.current = desktopSidebarOpen;

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? null;
  const effectiveAgentId: AgentId = activeSession?.agentId ?? pendingAgentId;
  const effectiveModelId: string | null = activeSession
    ? activeSession.modelId
    : pendingModelId;
  effectiveAgentIdRef.current = effectiveAgentId;
  effectiveModelIdRef.current = effectiveModelId;
  const effectiveReasoningEffort: string | null = activeSession
    ? activeSession.reasoningEffort
    : pendingEffort;
  const effectiveThinkingEnabled: boolean = activeSession
    ? activeSession.thinkingEnabled
    : pendingThinkingEnabled;
  const effectiveLearningDepth: LearningDepth =
    activeSession?.learningDepth ?? pendingLearningDepth;

  const handleToggleLocale = useCallback(() => {
    setLocale((prev) => {
      const next: Locale = prev === 'zh' ? 'en' : 'zh';
      saveLocale(next);
      return next;
    });
  }, []);

  const handleToggleDesktopSidebar = useCallback(() => {
    setDesktopSidebarOpen((prev) => {
      const next = !prev;
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(SIDEBAR_OPEN_STORAGE_KEY, String(next));
      }
      setDesktopLabWidth((w) => clampLabWidth(w, next, window.innerWidth));
      return next;
    });
  }, []);

  const triggerLabSetupPlan = useCallback((plan: LabSetupPlan) => {
    const label =
      plan.note ||
      (plan.packages.length > 0 ? plan.packages.join(', ') : 'sandbox');
    if (labNoticeTimerRef.current) {
      clearTimeout(labNoticeTimerRef.current);
      labNoticeTimerRef.current = null;
    }
    setLabSetupNotice({
      status: 'active',
      text: `${MESSAGES[localeRef.current].labProvisioningBanner}: ${label}...`,
    });

    void (async () => {
      const initial = await terminalRef.current?.provisionPlan(plan);
      if (!initial) {
        setLabSetupNotice(null);
        return;
      }
      if (initial.ok) {
        setLabSetupNotice({
          status: 'success',
          text: `${MESSAGES[localeRef.current].labProvisionDoneBanner} (${label})`,
        });
        labNoticeTimerRef.current = setTimeout(() => {
          setLabSetupNotice(null);
        }, 4500);
        return;
      }

      // Launch isolated background subprocess to diagnose & attempt repair (never touches main chat!)
      setLabSetupNotice({
        status: 'active',
        text: MESSAGES[localeRef.current].labProvisionDiagnosingBanner,
      });

      let repair: LabRepairResponse;
      try {
        const res = await api.repairLabSetup({
          agentId: effectiveAgentIdRef.current,
          modelId: effectiveModelIdRef.current,
          locale: localeRef.current,
          failed: initial,
          labEnv: terminalRef.current?.getEnvironment() ?? null,
        });
        repair = res.repair;
      } catch (err) {
        const isZh = localeRef.current === 'zh';
        const msg = err instanceof Error ? err.message : String(err);
        repair = {
          diagnosis: initial.error || msg,
          impact: isZh
            ? '右侧终端未能安装所需依赖，涉及这些工具的实操命令暂不可用；但左侧导师对话与其余内置命令仍可正常使用。'
            : 'Required packages could not be installed in Practice Lab; commands using them will not run yet, while tutoring continues normally.',
          suggestion: isZh
            ? '建议点击下方「重置终端磁盘」清空旧缓存后重试，或继续概念学习。'
            : 'Click "Reset Lab Disk" below to clear space and retry, or continue learning via Q&A.',
          canRetry: false,
          retryPlan: null,
        };
      }

      // If the background subprocess proposed a safer/corrected Alpine plan, retry once automatically
      if (repair.canRetry && repair.retryPlan) {
        const retryLabel =
          repair.retryPlan.note ||
          repair.retryPlan.packages.join(', ') ||
          label;
        setLabSetupNotice({
          status: 'active',
          text: `${MESSAGES[localeRef.current].labProvisionRetryingBanner}: ${retryLabel}...`,
        });
        const retryRes = await terminalRef.current?.provisionPlan(repair.retryPlan);
        if (retryRes?.ok) {
          setLabSetupNotice({
            status: 'success',
            text: `${MESSAGES[localeRef.current].labProvisionHealedBanner} (${retryLabel})`,
          });
          labNoticeTimerRef.current = setTimeout(() => {
            setLabSetupNotice(null);
          }, 4500);
          return;
        }
        // Retry also failed — show modal with full root cause + impact!
        setLabSetupNotice(null);
        setLabFailureModal({
          repair,
          failed: retryRes ?? initial,
        });
        return;
      }

      // Cannot auto-repair — pop up modal explaining root cause & impact on learning
      setLabSetupNotice(null);
      setLabFailureModal({
        repair,
        failed: initial,
      });
    })();
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      const auth = await api.getAuthStatus();
      setAuthStatus(auth);
      if (!auth.authenticated) return;

      const [{ agents: agentList }, { sessions: sessionList }, { profile }, voiceInfo] =
        await Promise.all([
          api.listAgents(),
          api.listSessions(),
          api.getProfile().catch(() => ({ profile: createDefaultUserProfile() })),
          api.getVoiceStatus().catch(() => null),
        ]);
      setAgents(agentList);
      setSessions(sessionList);
      setUserProfile(profile);
      setVoiceStatus(voiceInfo);
      setPendingLearningDepth(profile.defaultDepth);

      const preferredAgent =
        agentList.find((a) => a.installed)?.id ?? 'antigravity';
      setPendingAgentId(preferredAgent);

      if (sessionList.length > 0) {
        setActiveSessionId((prev) =>
          prev && sessionList.some((s) => s.id === prev) ? prev : sessionList[0].id,
        );
      } else {
        setActiveSessionId(null);
        setMessages([]);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load workspace');
    }
  }, []);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    return () => {
      if (labNoticeTimerRef.current) clearTimeout(labNoticeTimerRef.current);
    };
  }, []);

  // Pre-turn model & per-model effort discovery for the currently selected installed agent
  useEffect(() => {
    if (!authStatus?.authenticated) return;
    const agentId = effectiveAgentId;
    const desc = agents.find((a) => a.id === agentId);
    if (!desc?.installed) return;

    const targetModelId = effectiveModelId ?? desc.defaultModelId ?? null;
    const needsInitialModels =
      desc.models.length === 0 && !probedAgentsRef.current.has(agentId);
    const modelCacheKey = targetModelId ? `${agentId}:${targetModelId}` : null;
    const needsModelEffortProbe =
      Boolean(modelCacheKey) && !probedModelKeysRef.current.has(modelCacheKey!);

    if (!needsInitialModels && !needsModelEffortProbe) return;

    if (needsInitialModels) probedAgentsRef.current.add(agentId);
    if (modelCacheKey) probedModelKeysRef.current.add(modelCacheKey);
    probeModels(agentId, targetModelId);
  }, [effectiveAgentId, effectiveModelId, agents, authStatus?.authenticated]);

  function probeModels(agentId: AgentId, targetModelId: string | null, manual = false) {
    setProbingAgentId(agentId);

    void api
      .probeAgent(agentId, targetModelId, manual)
      .then((res) => {
        setAgents((prev) =>
          prev.map((a) => (a.id === res.agent.id ? res.agent : a)),
        );
        if (manual) {
          if (activeSessionId) {
            setSessionModels((prev) => {
              const next = { ...prev };
              delete next[activeSessionId];
              return next;
            });
          }
          for (const key of probedModelKeysRef.current) {
            if (key.startsWith(agentId + ':')) probedModelKeysRef.current.delete(key);
          }
          const count = res.agent.models.length;
          showToast(localeRef.current === 'zh' ? `已刷新，共 ${count} 个模型` : `Refreshed ${count} models`, 'success');
        }
        const resolvedModelId = res.modelId ?? res.agent.defaultModelId ?? targetModelId;
        if (resolvedModelId) {
          const key = `${agentId}:${resolvedModelId}`;
          probedModelKeysRef.current.add(key);
          setModelEffortsMap((prev) => ({
            ...prev,
            [key]: {
              options: res.effortOptions ?? [],
              defaultEffort: res.defaultEffort,
            },
          }));
        }
      })
      .catch(() => {
        if (manual || agentId === 'codex') {
          showToast(localeRef.current === 'zh' ? '获取模型失败，请检查 CLI 登录状态后重试' : 'Could not load models. Check CLI login and retry.', 'error');
        }
      })
      .finally(() => {
        setProbingAgentId((curr) => (curr === agentId ? null : curr));
      });
  }


  // Desktop split-pane mouse drag resize + viewport clamp
  useEffect(() => {
    function handleWindowResize() {
      setDesktopLabWidth((prev) =>
        clampLabWidth(prev, desktopSidebarOpenRef.current, window.innerWidth),
      );
    }
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, []);

  useEffect(() => {
    if (!resizingLab) return;

    function handleMouseMove(e: MouseEvent) {
      setDesktopLabWidth(
        clampLabWidth(
          window.innerWidth - e.clientX,
          desktopSidebarOpenRef.current,
          window.innerWidth,
        ),
      );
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

  // Hydrate selected session FIRST, then open SSE stream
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
          if (ev.activeTutorId) {
            setSessions(prev => prev.map(s => s.id === activeSessionId ? {
              ...s, activeTutorId: ev.activeTutorId!, tutorSelectionReason: ev.tutorSelectionReason,
            } : s));
          }
          if (ev.models && ev.models.length > 0) {
            setSessionModels((prev) => ({ ...prev, [activeSessionId]: ev.models! }));
          }
          if (ev.effortOptions && ev.effortOptions.length > 0) {
            setSessionEfforts((prev) => ({
              ...prev,
              [activeSessionId]: ev.effortOptions!,
            }));
          }
          if (ev.title || ev.currentModelId || ev.currentEffort) {
            setSessions((prev) =>
              prev.map((s) =>
                s.id === activeSessionId
                  ? {
                      ...s,
                      title: ev.title || s.title,
                      modelId: ev.currentModelId ?? s.modelId,
                      reasoningEffort: ev.currentEffort ?? s.reasoningEffort,
                    }
                  : s,
              ),
            );
          }
        } else if (ev.type === 'history_edited') {
          setMessages(prev => replaceTranscriptTail(prev, ev.replacedId, ev.message));
          setSessions(prev => prev.map(s => s.id === activeSessionId ? ev.session : s));
          setPendingApprovals([]);
          setStreaming(null);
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
        // Thinking stays collapsed until turn_done supplies the saved trace.
        // Avoid re-rendering the entire workbench for each hidden token.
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
        } else if (ev.type === 'lab_setup') {
          triggerLabSetupPlan(ev.plan);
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
          setAgentStatusDetail(null);
          setStreaming((prev) => {
            if (!prev || !ev.message.content.trim()) {
              setMessages((msgs) =>
                msgs.some((m) => m.id === ev.message.id) ? msgs : [...msgs, ev.message],
              );
              setLiveAnnouncement(MESSAGES[localeRef.current].responseReadyAnnouncement);
              return null;
            }
            return {
              ...prev,
              content: ev.message.content,
              thinking: ev.message.thinking ?? prev.thinking,
              toolCalls: ev.message.toolCalls ?? prev.toolCalls,
              usage: ev.message.usage ?? prev.usage,
              isDone: true,
              settledMessage: ev.message,
            };
          });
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
  }, [activeSessionId, authStatus?.authenticated, triggerLabSetupPlan]);

  function handleStartNewSessionCanvas() {
    if (activeSession) {
      setPendingAgentId(activeSession.agentId);
      setPendingModelId(activeSession.modelId);
      setPendingEffort(activeSession.agentId === 'opencode' && activeSession.reasoningEffort === 'default'
        ? null : activeSession.reasoningEffort);
      setPendingThinkingEnabled(activeSession.thinkingEnabled);
    }
    setPendingLearningDepth(userProfile.defaultDepth);
    setActiveSessionId(null);
    setMessages([]);
    setStreaming(null);
    setPendingApprovals([]);
    setLastRunCommand(null);
    setAgentStatusDetail(null);
    setAgentLiveStatus('available');
    setErrorBanner(null);
    setMobileSidebarOpen(false);
    setMobileTab('tutor');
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
      void terminalRef.current?.removeSessionWorkspace(id);
      const remaining = sessionsRef.current.filter((s) => s.id !== id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (activeSessionIdRef.current === id) {
        const nextId = remaining.length > 0 ? remaining[0].id : null;
        setActiveSessionId(nextId);
        if (nextId === null) {
          setMessages([]);
          setStreaming(null);
          setPendingApprovals([]);
          setLastRunCommand(null);
          setAgentStatusDetail(null);
          setAgentLiveStatus('available');
        }
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to delete session');
    }
  }

  async function handleUpdatePreferences(
    patch: Partial<{
      agentId: AgentId;
      modelId: string | null;
      reasoningEffort: string | null;
      thinkingEnabled: boolean;
    }>,
  ) {
    if (!activeSessionId) {
      if (patch.agentId !== undefined) {
        setPendingAgentId(patch.agentId);
        setPendingModelId(null);
        setPendingEffort(null);
      }
      if (patch.modelId !== undefined) {
        setPendingModelId(patch.modelId);
        setPendingEffort(null);
      }
      if (patch.reasoningEffort !== undefined) setPendingEffort(patch.reasoningEffort);
      if (patch.thinkingEnabled !== undefined) {
        setPendingThinkingEnabled(patch.thinkingEnabled);
      }
      return;
    }
    try {
      const nextPatch =
        patch.modelId !== undefined && patch.reasoningEffort === undefined
          ? { ...patch, reasoningEffort: null }
          : patch;
      const { session } = await api.updateSession(activeSessionId, nextPatch);
      setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to update session');
    }
  }

  const [pendingTutor, setPendingTutor] = useState<TutorSelection>('auto');
  const [switchingTutor, setSwitchingTutor] = useState(false);

  async function chooseTutor(tutorSelection: TutorSelection, prompt?: string) {
    if (!activeSessionId) return setPendingTutor(tutorSelection);
    const id = activeSessionId;
    setSwitchingTutor(true);
    try {
      const { session } = await api.updateSession(id, { tutorSelection });
      setSessions(prev => prev.map(s => s.id === id ? session : s));
      if (prompt && activeSessionIdRef.current === id) {
        await sendMessageInternal(prompt, null, { targetSessionId: id, skipTerminalContext: true, preserveDraftOnError: true });
      }
    } catch (error) {
      setErrorBanner(String(error));
    } finally {
      setSwitchingTutor(false);
    }
  }

  async function editMessage(messageId: string, lastId: string, content: string) {
    const id = activeSessionId;
    if (!id) return;
    const result = await api.sendMessage(id, content, {
      edit: { messageId, lastId },
      locale: localeRef.current,
      labEnv: terminalRef.current?.getEnvironment() ?? labEnv,
    });
    if (activeSessionIdRef.current !== id) return;
    setMessages(prev => replaceTranscriptTail(prev, messageId, result.userMessage));
    setSessions(prev => prev.map(s =>
      s.id === id && s.updatedAt < result.session.updatedAt ? result.session : s,
    ));
    setErrorBanner(null);
  }

  const sendMessageInternal = useCallback(
    async (
      rawText: string,
      explicitTerminalContext?: string | null,
      options?: {
        title?: string;
        topic?: string;
        recommendedTutor?: TutorId;
        isConceptEntry?: boolean;
        forceNewSession?: boolean;
        targetSessionId?: string | null;
        learningDepth?: LearningDepth;
        skipTerminalContext?: boolean;
        preserveDraftOnError?: boolean;
      },
    ) => {
      const text = rawText.trim();
      if (!text) return;

      let sid = options?.forceNewSession
        ? null
        : options?.targetSessionId !== undefined
          ? options.targetSessionId
          : activeSessionIdRef.current;

      let termContext: string | null = null;
      if (!options?.skipTerminalContext) {
        termContext = explicitTerminalContext ?? attachedTerminalOutput;
        if (!termContext && autoAttachTerminal && terminalRef.current) {
          const recent = terminalRef.current.getRecentOutput();
          if (recent) termContext = recent;
        }
      }

      const currentLabEnv = terminalRef.current?.getEnvironment() ?? labEnv;

      if (!options?.preserveDraftOnError) {
        setDraftInput('');
      }
      if (!options?.skipTerminalContext) {
        setAttachedTerminalOutput(null);
        setLastRunCommand(null);
      }
      setErrorBanner(null);

      try {
        if (!sid) {
          const { session: created } = await api.createSession({
            title: options?.title,
            topic: options?.topic,
            agentId: effectiveAgentId,
            modelId: effectiveModelId,
            reasoningEffort: effectiveReasoningEffort,
            thinkingEnabled: effectiveThinkingEnabled,
            tutorSelection: options?.forceNewSession ? 'auto' : pendingTutor,
            recommendedTutor: options?.recommendedTutor,
            learningDepth: options?.learningDepth ?? effectiveLearningDepth,
            depthConfirmed: true,
          });
          setPendingTutor('auto');
          sid = created.id;
          activeSessionIdRef.current = created.id;
          setMessages([]);
          setStreaming(null);
          setPendingApprovals([]);
          setSessions((prev) => [created, ...prev]);
          setActiveSessionId(created.id);
        }

        const res = await api.sendMessage(sid, text, {
          terminalContext: termContext,
          labEnv: currentLabEnv,
          locale: localeRef.current,
          isConceptEntry: options?.isConceptEntry,
        });
        if (activeSessionIdRef.current === sid) {
          setMessages((prev) =>
            prev.some((m) => m.id === res.userMessage.id)
              ? prev
              : [...prev, res.userMessage],
          );
        }
        if (res.session) {
          setSessions((prev) =>
            prev.map((s) => (s.id === res.session.id ? res.session : s)),
          );
        }
      } catch (err) {
        if (!options?.preserveDraftOnError) {
          setDraftInput(text);
        }
        setErrorBanner(err instanceof Error ? err.message : 'Failed to send message');
      }
    },
    [
      pendingTutor,
      attachedTerminalOutput,
      autoAttachTerminal,
      effectiveAgentId,
      effectiveLearningDepth,
      effectiveModelId,
      effectiveReasoningEffort,
      effectiveThinkingEnabled,
      labEnv,
    ],
  );

  function handlePickStarterTopic(topic: { recommendedTutor?: TutorId; title: string; prompt: string }) {
    void sendMessageInternal(topic.prompt, null, {
      recommendedTutor: topic.recommendedTutor,
      title: topic.title,
      topic: topic.title,
      isConceptEntry: true,
      skipTerminalContext: true,
      preserveDraftOnError: true,
    });
  }

  async function handleSaveProfile(patch: UserProfileInput) {
    setSavingProfile(true);
    setProfileError(null);
    try {
      const { profile } = await api.updateProfile(patch);
      setUserProfile(profile);
      setPendingLearningDepth(profile.defaultDepth);
      if (activeSessionId && patch.defaultDepth && patch.defaultDepth !== effectiveLearningDepth) {
        const { session } = await api.updateSession(activeSessionId, {
          learningDepth: patch.defaultDepth,
          depthConfirmed: true,
        });
        setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
      }
      setProfileModalOpen(false);
      showToast(MESSAGES[localeRef.current].profileSavedToast, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save profile';
      setProfileError(msg);
      showToast(msg, 'error');
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleSelectDepth(depth: LearningDepth) {
    const sid = activeSessionIdRef.current;
    if (!sid || confirmingDepthRef.current) return;
    confirmingDepthRef.current = true;
    setConfirmingDepth(true);
    try {
      const { session } = await api.updateSession(sid, {
        learningDepth: depth,
        depthConfirmed: true,
      });
      setSessions((prev) => prev.map((s) => (s.id === session.id ? session : s)));
      await sendMessageInternal(
        buildDepthSelectionUserMessage(depth, localeRef.current),
        null,
        {
          targetSessionId: sid,
          skipTerminalContext: true,
          preserveDraftOnError: true,
        },
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to confirm depth');
    } finally {
      confirmingDepthRef.current = false;
      setConfirmingDepth(false);
    }
  }

  function handleStartConceptSession(concept: NextConceptItem) {
    const prevTopic = activeSession?.topic || activeSession?.title || null;
    const prompt = buildConceptFollowUpPrompt(concept, prevTopic, localeRef.current);
    setMobileTab('tutor');
    void sendMessageInternal(prompt, null, {
      title: concept.title,
      topic: concept.title,
      isConceptEntry: true,
      forceNewSession: true,
      learningDepth: userProfile.defaultDepth,
      skipTerminalContext: true,
      preserveDraftOnError: true,
    });
  }

  async function handleRefreshTopics() {
    if (refreshingTopics) return;
    const currentLocale = localeRef.current;
    const currentList =
      aiTopicsByLocale[currentLocale] ?? mapStarterTopicsToItems(currentLocale);

    setRefreshingTopics(true);
    try {
      const { topics } = await api.refreshStarterTopics({
        agentId: effectiveAgentId,
        modelId: effectiveModelId,
        locale: currentLocale,
        excludeTitles: currentList.map((item) => item.title),
        focusDomain: topicFocusDomain.trim() || null,
      });
      if (topics.length > 0) {
        setAiTopicsByLocale((prev) => {
          const next = { ...prev, [currentLocale]: topics };
          saveCachedAiTopics(next);
          return next;
        });
        showToast(MESSAGES[currentLocale].topicsRefreshedToast, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      showToast(
        msg || MESSAGES[currentLocale].topicsRefreshFailedToast,
        'error',
      );
    } finally {
      setRefreshingTopics(false);
    }
  }

  function handleResetTopics() {
    const currentLocale = localeRef.current;
    setAiTopicsByLocale((prev) => {
      const next = { ...prev };
      delete next[currentLocale];
      saveCachedAiTopics(next);
      return next;
    });
    setTopicFocusDomain('');
  }

  async function handleCancelTurn() {
    if (!activeSessionId) return;
    await api.cancelTurn(activeSessionId).catch(() => {});
  }

  const handleStreamingSettled = useCallback(() => {
    setStreaming((prev) => {
      if (!prev || !prev.isDone) return prev;
      const finalMsg = prev.settledMessage;
      if (finalMsg) {
        setMessages((msgs) =>
          msgs.some((m) => m.id === finalMsg.id) ? msgs : [...msgs, finalMsg],
        );
      }
      setLiveAnnouncement(MESSAGES[localeRef.current].responseReadyAnnouncement);
      return null;
    });
  }, []);

  const handleRetryLastTurn = useCallback(() => {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    if (!lastUser) return;
    void sendMessageInternal(lastUser.content, lastUser.terminalContext ?? null);
  }, [messages, sendMessageInternal]);

  async function handleResolveApproval(approvalId: string, optionId: string) {
    if (!activeSessionId) return;
    await api.resolveApproval(activeSessionId, approvalId, optionId);
  }

  function handleRunInTerminal(command: string) {
    setDesktopLabOpen(true);
    setMobileTab('terminal');
    setLastRunCommand(command);
    void terminalRef.current?.runCommand(command);
    const firstLine = command.trim().split('\n')[0].slice(0, 36);
    showToast(
      locale === 'zh' ? `已在终端运行：${firstLine}` : `Running in Lab: ${firstLine}`,
      'info',
    );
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
      showToast(t.labEmptyOutputError, 'error');
      return;
    }
    setAttachedTerminalOutput(output);
    setMobileTab('tutor');
    if (!draftInput.trim()) {
      setDraftInput(t.shareOutputDefaultPrompt);
    }
    const lineCount = output.trim().split('\n').length;
    showToast(
      locale === 'zh'
        ? `已附带终端输出（${lineCount} 行）到输入框`
        : `Attached ${lineCount} lines of terminal output`,
      'success',
    );
  }

  function handleAskTutorFromVisual(prompt: string) {
    setMobileTab('tutor');
    setDraftInput(prompt);
  }

  function handleQuickVisualize() {
    const trimmed = draftInput.trim();
    if (trimmed) {
      const prompt =
        locale === 'zh'
          ? `请用一张紧凑的 \`\`\`visual 交互图直观演示「${trimmed}」（支持点击、步骤播放或参数调节），并在图后继续引导我理解。`
          : `Generate one compact interactive \`\`\`visual diagram explaining "${trimmed}" (clickable nodes, step playback, or tunable parameters), then ask one focused follow-up question.`;
      void sendMessageInternal(prompt);
      return;
    }
    const fallbackPrompt =
      locale === 'zh'
        ? '请用一张紧凑的 ```visual 交互图直观演示我们当前讨论的概念（支持点击、步骤播放或参数调节），并顺势提一个聚焦问题帮我加深理解。'
        : 'Generate one compact interactive ```visual diagram illustrating the concept we are currently discussing (clickable nodes, step playback, or tunable parameters), then ask one focused follow-up question.';
    void sendMessageInternal(fallbackPrompt);
  }

  function handleExportNotes() {
    if (!activeSession || messages.length === 0) return;
    const md = buildMarkdownExport(activeSession, messages, locale);
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName =
      activeSession.title
        .replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'socratic-notes';
    a.href = url;
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(
      locale === 'zh' ? `已导出笔记：${safeName}.md` : `Exported: ${safeName}.md`,
      'success',
    );
  }

  const handleGuestAskTutor = useCallback(
    (question: string, terminalOutput: string) => {
      setMobileTab('tutor');
      const finalQuestion =
        question ||
        (localeRef.current === 'zh'
          ? '请结合我刚刚在 Linux 终端里运行的命令和输出，帮我理解实验结果。'
          : 'Please review what I just ran in the Linux terminal and help me understand the result.');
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
      <div className="flex h-full items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--ink-muted)]">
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

  const currentAgentDesc = agents.find((a) => a.id === effectiveAgentId);
  const availableModels =
    (activeSessionId && effectiveAgentId !== 'codex' ? sessionModels[activeSessionId] : undefined) ??
    currentAgentDesc?.models ??
    [];
  const resolvedModelIdForEfforts =
    effectiveModelId ?? currentAgentDesc?.defaultModelId ?? availableModels[0]?.id ?? null;
  const cachedPerModelEfforts = resolvedModelIdForEfforts
    ? modelEffortsMap[`${effectiveAgentId}:${resolvedModelIdForEfforts}`]?.options
    : undefined;
  const availableEfforts =
    cachedPerModelEfforts ??
    (activeSessionId ? sessionEfforts[activeSessionId] : undefined) ??
    currentAgentDesc?.effortOptions ??
    [];

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      {/* Mobile Top Bar (< lg) */}
      <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-canvas)] px-3 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="ui-press inline-flex shrink-0 items-center gap-1.5 rounded-lg p-1.5 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          aria-label="Open learning history"
        >
          <Menu className="h-4 w-4 shrink-0" />
          <span className="hidden whitespace-nowrap text-[13.5px] font-semibold tracking-tight text-[var(--ink-primary)] min-[420px]:inline">
            {t.appName}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setProfileError(null);
              setProfileModalOpen(true);
            }}
            aria-label={t.profileBtnLabel}
            title={t.profileBtnTitle}
            className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--accent-ink)] hover:bg-[var(--bg-surface)]"
          >
            <UserCog className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme}
            className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handleToggleLocale}
            className="ui-press inline-flex h-7 items-center rounded-lg px-1.5 text-xs font-medium whitespace-nowrap text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            <span>{locale === 'zh' ? 'EN' : '中'}</span>
          </button>

          <Tabs variant="pill" size="sm" value={mobileTab}
            onValueChange={value => setMobileTab(value === 'terminal' ? 'terminal' : 'tutor')}>
            <TabsList aria-label={locale === 'zh' ? '切换工作区' : 'Switch pane'}>
              <TabsTrigger value="tutor" icon={<MessageSquare />}>{t.tutorTab}</TabsTrigger>
              <TabsTrigger value="terminal" icon={<TerminalSquare />}>{locale === 'zh' ? '终端' : 'Lab'}</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </div>

      {/* Main 3-Pane Body */}
      <div {...paneEvents} data-pane={mobileTab} className="relative flex min-h-0 flex-1 overflow-clip">
        {/* Smoothly Collapsible Desktop Sidebar */}
        <div
          aria-hidden={!desktopSidebarOpen}
          inert={!desktopSidebarOpen}
          style={{
            width: desktopSidebarOpen ? SIDEBAR_WIDTH_PX : 0,
            transition: 'width 260ms var(--ease-out-expo), opacity 200ms ease',
          }}
          className={`hidden shrink-0 overflow-hidden lg:block ${
            desktopSidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <div className="h-full" style={{ width: SIDEBAR_WIDTH_PX }}>
            <Sidebar
              locale={locale}
              sessions={sessions}
              activeSessionId={activeSessionId}
              authRequired={authStatus.authRequired}
              onSelect={(id) => setActiveSessionId(id)}
              onCreate={handleStartNewSessionCanvas}
              onRename={(id, title) => void handleRenameSession(id, title)}
              onDelete={handleDeleteSession}
              onLogout={() => void handleLogout()}
              onCollapseDesktop={handleToggleDesktopSidebar}
            />
          </div>
        </div>

        {/* Mobile Drawer Sidebar */}
        {mobile && (
          <Sheet side="left" bare size="sm" open={mobileSidebarOpen}
            onOpenChange={setMobileSidebarOpen} label={t.searchHistory} bodyClassName="p-0">
              <Sidebar
                locale={locale}
                sessions={sessions}
                activeSessionId={activeSessionId}
                authRequired={authStatus.authRequired}
                onSelect={(id) => {
                  setActiveSessionId(id);
                  setMobileSidebarOpen(false);
                }}
                onCreate={handleStartNewSessionCanvas}
                onRename={(id, title) => void handleRenameSession(id, title)}
                onDelete={handleDeleteSession}
                onLogout={() => void handleLogout()}
                onCloseMobile={() => setMobileSidebarOpen(false)}
              />
          </Sheet>
        )}

        {/* Center Tutor Pane */}
        <div
          inert={mobile && mobileTab !== 'tutor'}
          className="mobile-pane @container/workspace relative flex min-h-0 min-w-0 flex-1 flex-col"
        >
          <Suspense fallback={<div className="m-auto text-sm">{t.connecting}</div>}>
            <TutorPane
              pendingTutor={pendingTutor}
              switchingTutor={switchingTutor}
              onChooseTutor={chooseTutor}
              locale={locale}
              onToggleLocale={handleToggleLocale}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              session={activeSession}
              activeAgentId={effectiveAgentId}
              activeModelId={effectiveModelId}
              activeReasoningEffort={effectiveReasoningEffort}
              activeThinkingEnabled={effectiveThinkingEnabled}
              activeLearningDepth={effectiveLearningDepth}
              confirmingDepth={confirmingDepth}
              aiTopics={aiTopicsByLocale[locale] ?? null}
              refreshingTopics={refreshingTopics}
              topicFocusDomain={topicFocusDomain}
              messages={messages}
              streaming={streaming}
              pendingApprovals={pendingApprovals}
              agents={agents}
              availableModels={availableModels}
              availableEfforts={availableEfforts}
              onRefreshModels={() => probeModels(effectiveAgentId, effectiveModelId ?? null, true)}
              probingModels={probingAgentId === effectiveAgentId}
              agentLiveStatus={agentLiveStatus}
              agentStatusDetail={agentStatusDetail}
              labSetupNotice={labSetupNotice}
              errorBanner={errorBanner}
              draftInput={draftInput}
              attachedTerminalOutput={attachedTerminalOutput}
              autoAttachTerminal={autoAttachTerminal}
              terminalLineCount={terminalLineCount}
              lastRunCommand={lastRunCommand}
              liveAnnouncement={liveAnnouncement}
              onDraftInputChange={setDraftInput}
              onClearAttachedTerminal={() => setAttachedTerminalOutput(null)}
              onToggleAutoAttachTerminal={() => setAutoAttachTerminal((v) => !v)}
              onChangeAgent={(agentId) =>
                void handleUpdatePreferences({
                  agentId,
                  modelId: null,
                  reasoningEffort: null,
                })
              }
              onChangeModel={(modelId) => void handleUpdatePreferences({ modelId })}
              onChangeReasoningEffort={(reasoningEffort) =>
                void handleUpdatePreferences({
                  reasoningEffort,
                  ...(reasoningEffort === 'none'
                    ? { thinkingEnabled: false }
                    : !effectiveThinkingEnabled
                      ? { thinkingEnabled: true }
                      : {}),
                })
              }
              onToggleThinking={() =>
                void handleUpdatePreferences({
                  thinkingEnabled: !effectiveThinkingEnabled,
                })
              }
              onOpenProfileModal={() => {
                setProfileError(null);
                setProfileModalOpen(true);
              }}
              onTopicFocusDomainChange={setTopicFocusDomain}
              onRefreshTopics={() => void handleRefreshTopics()}
              onResetTopics={handleResetTopics}
              onSelectDepth={(depth) => void handleSelectDepth(depth)}
              onStartConceptSession={handleStartConceptSession}
              onSendMessage={(text) => void sendMessageInternal(text)}
              onEditMessage={editMessage}
              onRetryLastTurn={handleRetryLastTurn}
              onStreamingSettled={handleStreamingSettled}
              onPickStarterTopic={handlePickStarterTopic}
              onSendLastRunOutput={handleSendLastRunOutput}
              onDismissLastRun={() => setLastRunCommand(null)}
              onDiagnoseLabSetup={() => {}}
              onDismissLabSetupNotice={() => setLabSetupNotice(null)}
              onCancelTurn={() => void handleCancelTurn()}
              onResolveApproval={handleResolveApproval}
              onRunInTerminal={handleRunInTerminal}
              onAskTutorFromVisual={handleAskTutorFromVisual}
              onQuickVisualize={handleQuickVisualize}
              onExportNotes={handleExportNotes}
              onDismissError={() => setErrorBanner(null)}
              desktopSidebarOpen={desktopSidebarOpen}
              onToggleDesktopSidebar={handleToggleDesktopSidebar}
              desktopLabOpen={desktopLabOpen}
              onToggleDesktopLab={() => setDesktopLabOpen((v) => !v)}
              isTouchMobile={isTouchMobile}
              isMobileKeyboardOpen={isMobileKeyboardOpen}
              mobileViewportHeight={mobileViewportHeight}
              voiceStatus={voiceStatus}
              onVoiceStatusChange={setVoiceStatus}
            />
          </Suspense>
        </div>

        {/* Hairline Desktop Draggable Resize Handle */}
        {desktopLabOpen && (
          <div
            role="separator"
            aria-orientation="vertical"
            title={t.dragResizeHint}
            onMouseDown={() => setResizingLab(true)}
            className="group relative hidden w-px shrink-0 cursor-col-resize bg-[var(--hairline)] lg:block"
          >
            <div
              className={`absolute inset-y-0 -right-1 -left-1 z-10 transition-colors duration-150 ${
                resizingLab
                  ? 'bg-[var(--accent)]/45'
                  : 'bg-transparent group-hover:bg-[var(--accent)]/25'
              }`}
            />
          </div>
        )}

        {/* Right Unkernel Practice Lab */}
        <div
          style={desktopLabOpen ? { ['--lab-w' as string]: `${desktopLabWidth}px` } : undefined}
          inert={mobile && mobileTab !== 'terminal'}
          className={`lab-panel mobile-pane mobile-lab flex min-h-0 min-w-0 ${desktopLabOpen ? 'lg:flex lg:w-[var(--lab-w)] lg:flex-none' : 'lg:hidden'}`}
        >
          <Suspense fallback={<div className="m-auto text-sm">{t.connecting}</div>}>
            <TerminalLab
              ref={terminalRef}
              locale={locale}
              sessionId={activeSessionId}
              visible={mobile ? mobileTab === 'terminal' : desktopLabOpen}
              onShareOutput={handleShareTerminalOutput}
              onGuestAskTutor={handleGuestAskTutor}
              onEnvironmentChange={setLabEnv}
              onOutputLineCountChange={setTerminalLineCount}
            />
          </Suspense>
        </div>
      </div>

      {/* Modal shown when background repair subprocess cannot fix Lab environment */}
      {labFailureModal && (
        <LabRepairModal
          locale={locale}
          repair={labFailureModal.repair}
          failed={labFailureModal.failed}
          onResetDisk={() => void terminalRef.current?.resetDisk()}
          onClose={() => setLabFailureModal(null)}
        />
      )}

      {/* Global Learner Profile & AI Tutor Style Settings Modal */}
      <ProfileModal
        open={profileModalOpen}
        locale={locale}
        profile={userProfile}
        learningDepth={effectiveLearningDepth}
        saving={savingProfile}
        error={profileError}
        onClose={() => {
          setProfileError(null);
          setProfileModalOpen(false);
        }}
        onSave={handleSaveProfile}
      />

      {/* Non-blocking feedback toasts for copy, export, and terminal sync actions */}
      <ToastHost />
    </div>
  );
}
