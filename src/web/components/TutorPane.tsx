import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Download,
  Gauge,
  Languages,
  Loader2,
  Moon,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  RotateCcw,
  SendToBack,
  Sparkles,
  Sun,
  Terminal,
  UserCog,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  ApprovalRequest,
  LearningDepth,
  Locale,
  MessageRecord,
  NextConceptItem,
  SessionRecord,
  SuggestedTopicItem,
  ToolCallRecord,
  TutorMode,
  UsageInfo,
} from '../../shared/types.js';
import {
  LEARNING_DEPTH_META,
  mapStarterTopicsToItems,
  SOCRATIC_QUICK_ACTIONS,
  VALID_LEARNING_DEPTHS,
} from '../../shared/socratic.js';
import { MESSAGES } from '../i18n.js';
import type { ThemeMode } from '../theme.js';
import { SURFACE_UNITS } from '../streaming/config.js';
import { usePrefersReducedMotion } from '../streaming/rafHub.js';
import { StreamText } from '../streaming/StreamText.js';
import { WaitRose } from '../streaming/WaitRose.js';
import { MarkdownMessage } from './MarkdownMessage.js';
import { ApprovalCard } from './ApprovalCard.js';
import { SkillMapBar } from './SkillMapBar.js';
import { ComposerBar } from './ComposerBar.js';
import { SegmentedControl } from './SegmentedControl.js';
import { formatSessionDisplayTitle } from './Sidebar.js';
import { showToast } from './ToastHost.js';

// Play welcome grid stagger only on the first entry, never replay on re-renders or navigation back
let hasPlayedWelcomeEntry = false;

export interface StreamingDraft {
  messageId: string;
  content: string;
  thinking: string;
  toolCalls: ToolCallRecord[];
  usage: UsageInfo | null;
  isDone?: boolean;
  settledMessage?: MessageRecord;
  replayKey?: number;
}

export interface LabSetupBannerState {
  status: 'active' | 'success' | 'error';
  text: string;
  canDiagnose?: boolean;
}

interface TutorPaneProps {
  locale: Locale;
  onToggleLocale: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  session: SessionRecord | null;
  activeAgentId: AgentId;
  activeModelId: string | null;
  activeReasoningEffort: string | null;
  activeThinkingEnabled: boolean;
  activeTutorMode: TutorMode;
  activeLearningDepth: LearningDepth;
  confirmingDepth: boolean;
  aiTopics: SuggestedTopicItem[] | null;
  refreshingTopics: boolean;
  topicFocusDomain: string;
  messages: MessageRecord[];
  streaming: StreamingDraft | null;
  pendingApprovals: ApprovalRequest[];
  agents: AgentDescriptor[];
  availableModels: AgentModelOption[];
  availableEfforts: AgentEffortOption[];
  probingModels: boolean;
  agentLiveStatus: AgentStatusState;
  agentStatusDetail: string | null;
  labSetupNotice: LabSetupBannerState | null;
  errorBanner: string | null;
  draftInput: string;
  attachedTerminalOutput: string | null;
  autoAttachTerminal: boolean;
  terminalLineCount: number;
  lastRunCommand: string | null;
  liveAnnouncement: string;
  onDraftInputChange: (val: string) => void;
  onClearAttachedTerminal: () => void;
  onToggleAutoAttachTerminal: () => void;
  onChangeAgent: (agentId: AgentId) => void;
  onChangeModel: (modelId: string) => void;
  onChangeReasoningEffort: (effort: string) => void;
  onToggleThinking: () => void;
  onChangeTutorMode: (mode: TutorMode) => void;
  onChangeLearningDepth: (depth: LearningDepth) => void;
  onOpenProfileModal: () => void;
  onTopicFocusDomainChange: (val: string) => void;
  onRefreshTopics: () => void;
  onResetTopics: () => void;
  onSelectDepth: (depth: LearningDepth) => void;
  onStartConceptSession: (concept: NextConceptItem) => void;
  onSendMessage: (text: string) => void;
  onRetryLastTurn: () => void;
  onStreamingSettled: () => void;
  onPickStarterTopic: (topic: { title: string; prompt: string }) => void;
  onSendLastRunOutput: () => void;
  onDismissLastRun: () => void;
  onDiagnoseLabSetup: () => void;
  onDismissLabSetupNotice: () => void;
  onCancelTurn: () => void;
  onResolveApproval: (approvalId: string, optionId: string) => Promise<void>;
  onRunInTerminal: (command: string) => void;
  onAskTutorFromVisual: (prompt: string) => void;
  onQuickVisualize: () => void;
  onExportNotes: () => void;
  onDismissError: () => void;
  desktopSidebarOpen: boolean;
  onToggleDesktopSidebar: () => void;
  desktopLabOpen: boolean;
  onToggleDesktopLab: () => void;
}

function ThinkingBlock({
  locale,
  thinking,
  streaming,
  isDone,
  replayKey,
}: {
  locale: Locale;
  thinking: string;
  streaming?: boolean;
  isDone?: boolean;
  replayKey?: number;
}) {
  const t = MESSAGES[locale];
  const [open, setOpen] = useState(Boolean(streaming));
  if (!thinking.trim()) return null;

  return (
    <div className="mb-3 overflow-hidden rounded-xl bg-[var(--bg-surface)]/80">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-muted)]" /> : <ChevronRight className="h-3.5 w-3.5 text-[var(--ink-muted)]" />}
        <Brain className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
        <span>{streaming && !isDone ? t.thinkingActive : t.reasoningTrace}</span>
      </button>
      {open && (
        <div className="max-h-52 overflow-y-auto border-t border-[var(--hairline)] px-3.5 py-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink-secondary)]">
          {streaming ? (
            <StreamText
              text={thinking}
              isDone={Boolean(isDone)}
              unit={SURFACE_UNITS.thinking}
              replayKey={replayKey}
            />
          ) : (
            thinking
          )}
        </div>
      )}
    </div>
  );
}

function ToolCallsList({
  toolCalls,
  streaming,
}: {
  toolCalls: ToolCallRecord[];
  streaming?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <div className="mb-3 space-y-1.5">
      {toolCalls.map((tc) => {
        const expanded = expandedId === tc.id;
        const isActiveTool = tc.status === 'running' || tc.status === 'pending';
        return (
          <div
            key={tc.id}
            className="overflow-hidden rounded-xl bg-[var(--bg-surface)]/80 text-xs"
          >
            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : tc.id)}
              className="flex w-full items-center gap-2 px-3 py-2 text-left transition-colors hover:bg-[var(--bg-surface-hover)]"
            >
              {isActiveTool ? (
                <Loader2
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)] ${
                    reducedMotion ? '' : 'animate-spin'
                  }`}
                />
              ) : tc.status === 'completed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok-ink)]" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-[var(--status-err-ink)]" />
              )}
              <Wrench className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
              <span className="truncate font-mono text-xs text-[var(--ink-primary)]">{tc.title}</span>
              <span className="ml-auto shrink-0 rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 text-xs text-[var(--ink-secondary)]">
                {tc.status}
              </span>
            </button>
            {expanded && (tc.input || tc.output) && (
              <div className="space-y-2 border-t border-[var(--hairline)] bg-[var(--bg-code)] p-3 font-mono text-xs leading-relaxed">
                {tc.input && (
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                      Input
                    </div>
                    <pre className="max-h-32 overflow-auto whitespace-pre-wrap text-[var(--ink-primary)]">
                      {tc.input}
                    </pre>
                  </div>
                )}
                {tc.output && (
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--ink-muted)]">
                      Output
                    </div>
                    <pre className="max-h-36 overflow-auto whitespace-pre-wrap text-[var(--ink-secondary)]">
                      {streaming ? (
                        <StreamText
                          text={tc.output}
                          isDone={!isActiveTool}
                          unit={SURFACE_UNITS.toolOutput}
                        />
                      ) : (
                        tc.output
                      )}
                    </pre>
                  </div>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SettledMessageActions({
  locale,
  content,
  canRetry,
  onRetry,
}: {
  locale: Locale;
  content: string;
  canRetry: boolean;
  onRetry: () => void;
}) {
  const t = MESSAGES[locale];
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      showToast(
        locale === 'zh' ? '已复制导师回复到剪贴板' : 'Copied tutor reply to clipboard',
        'success',
      );
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <div className="stream-actions-fade mt-2.5 flex items-center gap-1">
      <button
        type="button"
        onClick={() => void handleCopy()}
        className={`ui-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium ${
          copied
            ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok-ink)]'
            : 'text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]'
        }`}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        <span>{copied ? t.copied : t.copy}</span>
      </button>
      {canRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="ui-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{t.retry}</span>
        </button>
      )}
    </div>
  );
}

export function TutorPane(props: TutorPaneProps) {
  const {
    locale,
    onToggleLocale,
    theme,
    onToggleTheme,
    session,
    activeAgentId,
    activeModelId,
    activeReasoningEffort,
    activeThinkingEnabled,
    activeTutorMode,
    activeLearningDepth,
    confirmingDepth,
    aiTopics,
    refreshingTopics,
    topicFocusDomain,
    messages,
    streaming,
    pendingApprovals,
    agents,
    availableModels,
    availableEfforts,
    probingModels,
    agentLiveStatus,
    agentStatusDetail,
    labSetupNotice,
    errorBanner,
    draftInput,
    attachedTerminalOutput,
    autoAttachTerminal,
    terminalLineCount,
    lastRunCommand,
    liveAnnouncement,
    onDraftInputChange,
    onClearAttachedTerminal,
    onToggleAutoAttachTerminal,
    onChangeAgent,
    onChangeModel,
    onChangeReasoningEffort,
    onToggleThinking,
    onChangeTutorMode,
    onChangeLearningDepth,
    onOpenProfileModal,
    onTopicFocusDomainChange,
    onRefreshTopics,
    onResetTopics,
    onSelectDepth,
    onStartConceptSession,
    onSendMessage,
    onRetryLastTurn,
    onStreamingSettled,
    onPickStarterTopic,
    onSendLastRunOutput,
    onDismissLastRun,
    onDiagnoseLabSetup,
    onDismissLabSetupNotice,
    onCancelTurn,
    onResolveApproval,
    onRunInTerminal,
    onAskTutorFromVisual,
    onQuickVisualize,
    onExportNotes,
    onDismissError,
    desktopSidebarOpen,
    onToggleDesktopSidebar,
    desktopLabOpen,
    onToggleDesktopLab,
  } = props;

  const t = MESSAGES[locale];
  const reducedMotion = usePrefersReducedMotion();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const [dismissedNotInstalledAgent, setDismissedNotInstalledAgent] = useState<string | null>(null);
  const [depthMenuOpen, setDepthMenuOpen] = useState(false);
  const depthMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setDismissedNotInstalledAgent(null);
  }, [activeAgentId]);

  useEffect(() => {
    if (!depthMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (depthMenuRef.current && !depthMenuRef.current.contains(e.target as Node)) {
        setDepthMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDepthMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [depthMenuOpen]);

  const shouldAnimateWelcome = useRef(!hasPlayedWelcomeEntry).current;
  useEffect(() => {
    if (messages.length === 0 && !streaming) {
      hasPlayedWelcomeEntry = true;
    }
  }, [messages.length, streaming]);

  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 56;
    isAtBottomRef.current = atBottom;
    setShowJumpLatest(!atBottom);
  }, []);

  const jumpToLatest = useCallback(() => {
    isAtBottomRef.current = true;
    setShowJumpLatest(false);
    bottomRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [reducedMotion]);

  useEffect(() => {
    if (!isAtBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, streaming?.content, streaming?.thinking, pendingApprovals.length]);

  const currentAgent = agents.find((a) => a.id === activeAgentId);
  const isBusy = Boolean(streaming && !streaming.isDone);

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;
  const lastMessageId = messages[messages.length - 1]?.id;

  const displayedTopics: SuggestedTopicItem[] =
    aiTopics && aiTopics.length > 0 ? aiTopics : mapStarterTopicsToItems(locale);
  const activeDepthMeta = LEARNING_DEPTH_META[activeLearningDepth];

  return (
    <main className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      {/* Screen reader polite announcement on turn completion */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Single-Line Instrument Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-[var(--hairline)] bg-[var(--bg-canvas)] px-4">
        <div className="flex min-w-0 items-center gap-2">
          {!desktopSidebarOpen && (
            <button
              type="button"
              onClick={onToggleDesktopSidebar}
              title={t.showSidebar}
              aria-label={t.showSidebar}
              className="ui-press hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
            >
              <PanelLeftOpen className="h-4 w-4" />
              <span>{t.appName}</span>
            </button>
          )}
          {session ? (
            <div
              className="truncate text-[13.5px] font-medium tracking-tight text-[var(--ink-primary)]"
              title={session.title}
            >
              {formatSessionDisplayTitle(session.title)}
            </div>
          ) : (
            <div className="truncate text-[13.5px] font-medium tracking-tight text-[var(--ink-muted)]">
              {t.newSession}
            </div>
          )}
        </div>

        {/* Sliding Segmented Mode Control + Quiet Utility Actions */}
        <div className="flex shrink-0 items-center gap-1.5">
          <SegmentedControl
            value={activeTutorMode}
            disabled={isBusy}
            ariaLabel="Tutor mode"
            onChange={onChangeTutorMode}
            options={[
              {
                value: 'socratic',
                label: t.socraticMode,
                icon: (
                  <Compass
                    className={`h-3.5 w-3.5 ${
                      activeTutorMode === 'socratic'
                        ? 'text-[var(--accent-ink)]'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  />
                ),
              },
              {
                value: 'direct',
                label: t.directMode,
                icon: <Sparkles className="h-3.5 w-3.5" />,
              },
            ]}
          />

          {session && activeTutorMode === 'socratic' && (
            <div ref={depthMenuRef} className="relative">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setDepthMenuOpen((v) => !v)}
                title={t.depthHeaderTooltip}
                aria-expanded={depthMenuOpen}
                className="ui-press inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)] disabled:opacity-50"
              >
                <Gauge className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
                <span className="hidden sm:inline">{activeDepthMeta.shortLabel[locale]}</span>
                <ChevronDown className="h-3 w-3 text-[var(--ink-muted)]" />
              </button>
              {depthMenuOpen && (
                <div
                  role="menu"
                  className="ui-popover-down absolute top-full right-0 z-40 mt-1.5 w-56 rounded-xl bg-[var(--bg-elevated)] p-1.5 shadow-xl ring-1 ring-[var(--hairline-strong)]"
                >
                  {VALID_LEARNING_DEPTHS.map((depthId) => {
                    const meta = LEARNING_DEPTH_META[depthId];
                    const selected = depthId === activeLearningDepth;
                    return (
                      <button
                        key={depthId}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setDepthMenuOpen(false);
                          if (depthId !== activeLearningDepth) {
                            onChangeLearningDepth(depthId);
                          }
                        }}
                        className={`ui-press flex w-full flex-col rounded-lg px-2.5 py-2 text-left text-xs ${
                          selected
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                            : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold">{meta.label[locale]}</span>
                          <span className="tabular-nums-mono text-xs opacity-80">
                            {meta.roundsText[locale]}
                          </span>
                        </div>
                        <span className="mt-0.5 text-xs text-[var(--ink-muted)]">
                          {meta.summary[locale]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onOpenProfileModal}
            title={t.profileBtnTitle}
            aria-label={t.profileBtnLabel}
            className="ui-press hidden h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
          >
            <UserCog className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
            <span>{t.profileBtnLabel}</span>
          </button>

          <div className="mx-0.5 hidden h-4 w-px bg-[var(--hairline)] sm:block" />

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onExportNotes}
              title={t.exportNotes}
              aria-label={t.exportNotes}
              className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
            >
              <Download className="h-4 w-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme}
            aria-label={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme}
            className="ui-press hidden h-8 w-8 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onToggleLocale}
            title={locale === 'zh' ? 'Switch to English' : '切换为中文'}
            className="ui-press hidden h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
          >
            <Languages className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
            <span>{locale === 'zh' ? 'EN' : '中文'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDesktopLab}
            title={desktopLabOpen ? t.collapseLab : t.showLab}
            aria-label={desktopLabOpen ? t.collapseLab : t.showLab}
            className="ui-press hidden h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
          >
            {desktopLabOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <>
                <PanelRightOpen className="h-4 w-4 text-[var(--status-ok-ink)]" />
                <span>{t.labToggle}</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Structured Skill Mastery Progress Bar */}
      {session?.skillMap && (
        <SkillMapBar
          locale={locale}
          skillMap={session.skillMap}
          disabled={isBusy}
          onRefresh={() => {
            const progressAction = SOCRATIC_QUICK_ACTIONS.find((a) => a.id === 'progress');
            if (progressAction) onSendMessage(progressAction.prompt[locale]);
          }}
        />
      )}

      {/* Agent Not Installed Notice (concise, single-language, dismissible) */}
      {currentAgent &&
        !currentAgent.installed &&
        dismissedNotInstalledAgent !== currentAgent.id && (
          <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--bg-surface)] px-4 py-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
            <div className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--status-warn)]"
              />
              <span className="truncate">
                <strong className="font-semibold text-[var(--ink-primary)]">
                  {currentAgent.name}
                </strong>{' '}
                {locale === 'zh'
                  ? '未在本机 PATH 中检测到，请安装后刷新或在下方切换其他 Agent。'
                  : 'CLI not found in PATH — install it or switch agent below.'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDismissedNotInstalledAgent(currentAgent.id)}
              aria-label={t.cancel}
              className="ui-press shrink-0 rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

      {/* AI Auto-Provisioning Banner */}
      {labSetupNotice && (
        <div
          className={`flex items-center justify-between gap-2 border-b border-[var(--hairline)] px-4 py-2 text-xs leading-relaxed ${
            labSetupNotice.status === 'error'
              ? 'bg-[var(--status-warn-bg)] text-[var(--status-warn-ink)]'
              : 'bg-[var(--status-ok-bg)] text-[var(--status-ok-ink)]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {labSetupNotice.status === 'active' ? (
              <Loader2
                className={`h-3.5 w-3.5 shrink-0 ${reducedMotion ? '' : 'animate-spin'}`}
              />
            ) : labSetupNotice.status === 'error' ? (
              <XCircle className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">{labSetupNotice.text}</span>
          </div>
          {labSetupNotice.status === 'error' && (
            <div className="flex shrink-0 items-center gap-1.5">
              {labSetupNotice.canDiagnose && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onDiagnoseLabSetup}
                  className="ui-press rounded-md bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {t.labDiagnoseBtn}
                </button>
              )}
              <button
                type="button"
                onClick={onDismissLabSetupNotice}
                className="ui-press rounded-md p-1 hover:bg-black/10"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] bg-[var(--status-err-bg)] px-4 py-2 text-xs leading-relaxed text-[var(--status-err-ink)]">
          <span className="truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="ui-press rounded-md p-1 hover:bg-black/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Editorial Document Stream & Starter Workspace */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="relative min-h-0 flex-1 overflow-y-auto px-5 py-6"
      >
        <div className="mx-auto max-w-[740px] space-y-6">
          {messages.length === 0 && !streaming && (
            <div className="pt-1 pb-2">
              <div className="mb-5">
                <h1 className="text-[22px] font-semibold tracking-tight leading-[1.3] text-[var(--ink-primary)]">
                  {t.welcomeTitle}
                </h1>
                <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
                  {t.welcomeSubtitle}
                </p>
              </div>

              <div className="mb-3 flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={topicFocusDomain}
                  disabled={refreshingTopics}
                  onChange={(e) => onTopicFocusDomainChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !refreshingTopics) {
                      e.preventDefault();
                      onRefreshTopics();
                    }
                  }}
                  placeholder={t.topicsDomainPlaceholder}
                  className="min-w-[180px] flex-1 rounded-xl bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] transition focus:ring-[var(--accent-ring)] disabled:opacity-50"
                />
                <div className="flex items-center gap-1.5">
                  {aiTopics && aiTopics.length > 0 && (
                    <>
                      <span className="rounded-lg bg-[var(--accent-soft)] px-2 py-1 text-xs font-medium text-[var(--accent-ink)]">
                        {t.topicsAiBadge}
                      </span>
                      <button
                        type="button"
                        disabled={refreshingTopics}
                        onClick={onResetTopics}
                        className="ui-press rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-45"
                      >
                        {t.topicsResetDefaultBtn}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={refreshingTopics || isBusy}
                    onClick={onRefreshTopics}
                    className="ui-press inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-soft)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-ink)] hover:bg-[var(--accent-soft-hover)] disabled:opacity-55"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${
                        refreshingTopics && !reducedMotion ? 'animate-spin' : ''
                      }`}
                    />
                    <span>{refreshingTopics ? t.topicsRefreshingBtn : t.topicsRefreshBtn}</span>
                  </button>
                </div>
              </div>

              <div
                className={`grid grid-cols-1 gap-3 transition-opacity duration-200 sm:grid-cols-2 ${
                  refreshingTopics ? 'pointer-events-none opacity-55' : 'opacity-100'
                }`}
              >
                {displayedTopics.map((topic, idx) => (
                  <button
                    key={topic.id}
                    type="button"
                    disabled={isBusy || refreshingTopics}
                    onClick={() =>
                      onPickStarterTopic({
                        title: topic.title,
                        prompt: topic.prompt,
                      })
                    }
                    style={
                      shouldAnimateWelcome
                        ? ({ ['--stagger-i' as string]: idx } as React.CSSProperties)
                        : undefined
                    }
                    className={`ui-press group flex flex-col justify-between rounded-xl bg-[var(--bg-surface)] px-4 py-3.5 text-left hover:bg-[var(--bg-surface-hover)] ${
                      shouldAnimateWelcome ? 'ui-stagger-in' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="tabular-nums-mono font-medium text-[var(--accent-ink)]">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span className="text-[var(--ink-muted)]">
                          {topic.tag}
                        </span>
                      </div>
                      <div className="mt-1.5 text-[14px] font-semibold leading-snug text-[var(--ink-primary)]">
                        {topic.title}
                      </div>
                      <div className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                        {topic.description}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {msg.role === 'user' ? (
                <div className="max-w-[85%] space-y-2">
                  {msg.terminalContext && (
                    <details className="rounded-xl bg-[var(--status-ok-bg)] px-3.5 py-2 text-xs text-[var(--status-ok-ink)]">
                      <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
                        <Terminal className="h-3.5 w-3.5" />
                        {t.attachedOutputTitle}
                      </summary>
                      <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-[var(--bg-code)] p-2.5 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[var(--ink-primary)]">
                        {msg.terminalContext}
                      </pre>
                    </details>
                  )}
                  <div className="rounded-2xl rounded-br-md bg-[var(--bg-surface)] px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap text-[var(--ink-primary)]">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <article className="w-full">
                  <div className="mb-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <span className="font-semibold text-[var(--ink-secondary)]">
                      {t.tutorRoleName}
                    </span>
                    {msg.usage?.totalTokens && (
                      <span className="tabular-nums-mono text-xs text-[var(--ink-muted)]">
                        {msg.usage.totalTokens.toLocaleString()} tok
                      </span>
                    )}
                  </div>
                  {msg.thinking && <ThinkingBlock locale={locale} thinking={msg.thinking} />}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <ToolCallsList toolCalls={msg.toolCalls} />
                  )}
                  <div className="pl-0.5">
                    <MarkdownMessage
                      locale={locale}
                      content={msg.content}
                      onRunInTerminal={onRunInTerminal}
                      onAskTutorFromVisual={onAskTutorFromVisual}
                      onSelectDepth={onSelectDepth}
                      onStartConceptSession={onStartConceptSession}
                      defaultDepth={activeLearningDepth}
                      activeDepth={activeLearningDepth}
                      depthInteractive={
                        msg.id === lastAssistantId &&
                        msg.id === lastMessageId &&
                        !streaming &&
                        !session?.depthConfirmed
                      }
                      cardsDisabled={isBusy || confirmingDepth}
                    />
                  </div>
                  <SettledMessageActions
                    locale={locale}
                    content={msg.content}
                    canRetry={msg.id === lastAssistantId && !streaming}
                    onRetry={onRetryLastTurn}
                  />
                </article>
              )}
            </div>
          ))}

          {/* Active Streaming Assistant Document Stream */}
          {streaming && (
            <article className="flex w-full flex-col items-start" aria-busy={!streaming.isDone}>
              <div className="mb-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full bg-[var(--accent)] ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
                <span className="font-medium text-[var(--ink-primary)]">{t.tutorRoleName}</span>
                {agentStatusDetail && (
                  <span className="text-[var(--ink-muted)]">{agentStatusDetail}</span>
                )}
              </div>
              <div className="w-full">
                {streaming.thinking && (
                  <ThinkingBlock
                    locale={locale}
                    thinking={streaming.thinking}
                    streaming
                    isDone={streaming.isDone}
                    replayKey={streaming.replayKey}
                  />
                )}
                {streaming.toolCalls.length > 0 && (
                  <ToolCallsList toolCalls={streaming.toolCalls} streaming />
                )}
                <div className="relative min-h-[2.5rem] pl-0.5">
                  <WaitRose
                    waiting={!streaming.content && !streaming.isDone}
                    label={t.thinkingWaitLabel}
                  />
                  {streaming.content && (
                    <MarkdownMessage
                      locale={locale}
                      content={streaming.content}
                      onRunInTerminal={onRunInTerminal}
                      onAskTutorFromVisual={onAskTutorFromVisual}
                      onSelectDepth={onSelectDepth}
                      onStartConceptSession={onStartConceptSession}
                      defaultDepth={activeLearningDepth}
                      activeDepth={activeLearningDepth}
                      depthInteractive={false}
                      cardsDisabled={true}
                      streaming
                      isDone={Boolean(streaming.isDone)}
                      replayKey={streaming.replayKey ?? streaming.messageId}
                      onSettled={onStreamingSettled}
                    />
                  )}
                </div>
              </div>
            </article>
          )}

          {/* Pending Tool Approvals */}
          {pendingApprovals.map((approval) => (
            <ApprovalCard
              key={approval.approvalId}
              locale={locale}
              approval={approval}
              onDecision={onResolveApproval}
            />
          ))}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer Footer (Clean surface dock + anchored Jump-to-Latest pill) */}
      <div className="relative bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/95 to-transparent px-5 pt-2 pb-4">
        {showJumpLatest && (messages.length > 0 || streaming) && (
          <div className="pointer-events-none absolute right-0 bottom-full left-0 z-20 mb-2 flex justify-center">
            <button
              type="button"
              onClick={jumpToLatest}
              className="ui-press pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-elevated)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] shadow-lg ring-1 ring-[var(--hairline-strong)] hover:text-[var(--accent-ink)]"
            >
              <ArrowDown className="h-3.5 w-3.5" />
              <span>{t.jumpToLatest}</span>
            </button>
          </div>
        )}
        <div className="mx-auto max-w-[740px] space-y-2.5">
          {/* Quick Socratic Action Strip (Single-row, lightweight, non-duplicative) */}
          {messages.length > 0 && (
            <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5">
              {SOCRATIC_QUICK_ACTIONS.filter((a) => a.id !== 'visualize').map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onSendMessage(action.prompt[locale])}
                  className="ui-press shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-45"
                >
                  {action.label[locale]}
                </button>
              ))}
            </div>
          )}

          {/* Closed-loop banner right after user clicked "Run in Lab" */}
          {lastRunCommand && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[var(--accent-soft)] px-3.5 py-2 text-xs text-[var(--ink-primary)]">
              <div className="flex min-w-0 items-center gap-2">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
                <span className="truncate">
                  {t.lastRunPrompt}:{' '}
                  <code className="font-mono text-xs text-[var(--accent-ink)]">
                    {lastRunCommand.split('\n')[0].slice(0, 48)}
                  </code>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onSendLastRunOutput}
                  className="ui-press inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  <SendToBack className="h-3 w-3" />
                  {t.sendLastRunToTutor}
                </button>
                <button
                  type="button"
                  onClick={onDismissLastRun}
                  className="ui-press rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Explicitly attached Terminal Output preview */}
          {attachedTerminalOutput && (
            <div className="flex items-start justify-between gap-2 rounded-xl bg-[var(--status-ok-bg)] px-3.5 py-2.5 text-xs text-[var(--status-ok-ink)]">
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-1.5 font-medium">
                  <Terminal className="h-3.5 w-3.5" />
                  {t.attachedNextBanner}
                </div>
                <pre className="max-h-20 overflow-hidden text-ellipsis whitespace-pre-wrap font-mono text-xs text-[var(--ink-secondary)]">
                  {attachedTerminalOutput.slice(-360)}
                </pre>
              </div>
              <button
                type="button"
                onClick={onClearAttachedTerminal}
                className="ui-press rounded-md p-1 text-[var(--ink-muted)] hover:bg-black/10 hover:text-[var(--ink-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <ComposerBar
            locale={locale}
            hasMessages={messages.length > 0}
            draftInput={draftInput}
            isBusy={isBusy}
            reducedMotion={reducedMotion}
            activeAgentId={activeAgentId}
            activeModelId={activeModelId}
            activeReasoningEffort={activeReasoningEffort}
            activeThinkingEnabled={activeThinkingEnabled}
            agents={agents}
            availableModels={availableModels}
            availableEfforts={availableEfforts}
            probingModels={probingModels}
            agentLiveStatus={agentLiveStatus}
            agentStatusDetail={agentStatusDetail}
            autoAttachTerminal={autoAttachTerminal}
            terminalLineCount={terminalLineCount}
            onDraftInputChange={onDraftInputChange}
            onChangeAgent={onChangeAgent}
            onChangeModel={onChangeModel}
            onChangeReasoningEffort={onChangeReasoningEffort}
            onToggleThinking={onToggleThinking}
            onToggleAutoAttachTerminal={onToggleAutoAttachTerminal}
            onQuickVisualize={onQuickVisualize}
            onSendMessage={onSendMessage}
            onCancelTurn={onCancelTurn}
          />
        </div>
      </div>
    </main>
  );
}
