import { StudyBook } from './StudyBook.js';
import { LabMark } from './LabMark.js';
import { Popover } from './knowns/ui/popover.js';
import { Input } from './knowns/ui/input.js';
import { Button } from './knowns/ui/button.js';
import { Tooltip } from './knowns/ui/tooltip.js';
import { MessageActions } from './knowns/ui/message-actions.js';
import { TopicIcon } from './TopicIcon.js';
import { useSpeech } from '../utils/useSpeech.js';
import type { TutorSelection } from '../../shared/types.js';
import { tutors } from '../../shared/tutors/registry.js';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUpRight,
  Volume2,
  Square,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Languages,
  Loader2,
  Moon,
  Pencil,
  PanelLeftOpen,
  PanelRightClose,
  Compass,
  PanelsTopLeft,
  SlidersHorizontal,
  SendToBack,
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
  UsageInfo,
  VoiceStatusResponse,
} from '../../shared/types.js';
import {
  mapStarterTopicsToItems,
  SOCRATIC_QUICK_ACTIONS,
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
  pendingTutor: TutorSelection;
  switchingTutor: boolean;
  onChooseTutor: (selection: TutorSelection, prompt?: string) => void;
  session: SessionRecord | null;
  activeAgentId: AgentId;
  activeModelId: string | null;
  activeReasoningEffort: string | null;
  activeThinkingEnabled: boolean;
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
  onRefreshModels: () => void;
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
  onOpenProfileModal: () => void;
  onTopicFocusDomainChange: (val: string) => void;
  onRefreshTopics: () => void;
  onResetTopics: () => void;
  onSelectDepth: (depth: LearningDepth) => void;
  onStartConceptSession: (concept: NextConceptItem) => void;
  onSendMessage: (text: string) => void;
  onEditMessage: (id: string, lastId: string, text: string) => Promise<void>;
  onRetryLastTurn: () => void;
  onStreamingSettled: () => void;
  onPickStarterTopic: (topic: SuggestedTopicItem) => void;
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
  isTouchMobile: boolean;
  isMobileKeyboardOpen: boolean;
  mobileViewportHeight: number | null;
  voiceStatus?: VoiceStatusResponse | null;
  onVoiceStatusChange?: (status: VoiceStatusResponse) => void;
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
  const [open, setOpen] = useState(false);
  if (!thinking.trim()) return null;

  return (
    <div className="mb-3 overflow-hidden rounded-xl bg-[var(--bg-surface)]/80">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-[var(--ink-secondary)] transition-colors hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-[var(--ink-muted)]" />
        )}
        <span>{t.reasoningTrace}</span>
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
  onSpeak,
  speaking,
  canRetry,
  onRetry,
  onEdit,
  editDisabled,
}: {
  locale: Locale;
  content: string;
  onSpeak?: () => void;
  speaking?: boolean;
  canRetry?: boolean;
  onRetry?: () => void;
  onEdit?: () => void;
  editDisabled?: boolean;
}) {
  const t = MESSAGES[locale];
  const zh = locale === 'zh';
  return (
    <div className={`stream-actions-fade flex items-center gap-1 ${onEdit ? 'justify-end' : 'mt-2.5'}`}>
      <MessageActions
        text={content}
        zh={zh}
        readAloud={false}
        onCopy={() => showToast(t.copied, 'success')}
        onCopyError={() => showToast(zh ? '复制失败，请检查剪贴板权限' : 'Could not copy. Check clipboard permissions.', 'error')}
        onRegenerate={canRetry ? onRetry : undefined}
      />
      {onSpeak && (
        <button type="button" onClick={onSpeak}
          className="ui-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]">
          {speaking ? <Square size={14} /> : <Volume2 size={14} />}
          {speaking ? (locale === 'zh' ? '停止朗读' : 'Stop') : (locale === 'zh' ? '朗读' : 'Read aloud')}
        </button>
      )}
      {onEdit && (
        <button type="button" onClick={onEdit} disabled={editDisabled}
          className="ui-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-40">
          <Pencil className="h-3.5 w-3.5" />
          {locale === 'zh' ? '编辑' : 'Edit'}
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
    onRefreshModels,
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
    isTouchMobile,
    isMobileKeyboardOpen,
    mobileViewportHeight,
    voiceStatus,
    onVoiceStatusChange,
  } = props;

  const t = MESSAGES[locale];
  const reducedMotion = usePrefersReducedMotion();
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);
  const [topicPicker, setTopicPicker] = useState(false);
  const [allTopics, setAllTopics] = useState(false);
  const [showJumpLatest, setShowJumpLatest] = useState(false);
  const [dismissedNotInstalledAgent, setDismissedNotInstalledAgent] = useState<string | null>(null);

  useEffect(() => {
    setDismissedNotInstalledAgent(null);
  }, [activeAgentId]);


  const shouldAnimateWelcome = useRef(!hasPlayedWelcomeEntry).current;
  useEffect(() => {
    if (messages.length === 0 && !streaming) {
      hasPlayedWelcomeEntry = true;
    }
  }, [messages.length, streaming]);

  const welcome = messages.length === 0 && !streaming;
  useEffect(() => {
    isAtBottomRef.current = true;
    setShowJumpLatest(false);
    if (welcome) {
      setAllTopics(false);
      scrollContainerRef.current?.scrollTo(0, 0);
    }
  }, [welcome, session?.id]);

  const handleScroll = useCallback(() => {
    if (welcome) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom <= 56;
    isAtBottomRef.current = atBottom;
    setShowJumpLatest(!atBottom);
  }, [welcome]);

  const jumpToLatest = useCallback(() => {
    isAtBottomRef.current = true;
    setShowJumpLatest(false);
    bottomRef.current?.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [reducedMotion]);

  useEffect(() => {
    if (welcome || !isAtBottomRef.current) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [
    welcome,
    session?.id,
    messages.length,
    streaming?.content,
    streaming?.thinking,
    pendingApprovals.length,
    isMobileKeyboardOpen,
    mobileViewportHeight,
  ]);

  const currentAgent = agents.find((a) => a.id === activeAgentId);
  const isBusy = props.switchingTutor || Boolean(streaming && !streaming.isDone);
  const zh = locale === 'zh';
  const speech = useSpeech(session?.id, zh);
  const selected = session?.activeTutorId ?? (session ? 'auto' : props.pendingTutor);
  const reason = session?.tutorSelectionReason === 'fallback'
    ? (zh ? '未识别到教学偏好，默认使用苏格拉底' : 'Default method for an unclear goal')
    : selected === 'feynman'
      ? (zh ? '先用类比建立直觉' : 'Build intuition with analogies')
      : (zh ? '通过提问推导原理' : 'Reason through questions');

  const [edit, setEdit] = useState<{ id: string; lastId: string; text: string } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  useEffect(() => setEdit(null), [session?.id]);

  async function submitEdit() {
    if (!edit?.text.trim() || savingEdit || streaming || isBusy) return;
    setSavingEdit(true);
    try {
      await props.onEditMessage(edit.id, edit.lastId, edit.text.trim());
      setEdit(null);
      jumpToLatest();
    } catch (err) {
      showToast(err instanceof Error ? err.message : (zh ? '重新发送失败' : 'Resend failed'), 'error');
    } finally {
      setSavingEdit(false);
    }
  }

  const lastAssistantId = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant')?.id;
  const lastMessageId = messages[messages.length - 1]?.id;

  const displayedTopics: SuggestedTopicItem[] =
    aiTopics && aiTopics.length > 0 ? aiTopics : mapStarterTopicsToItems(locale);

  function renderTopic(topic: SuggestedTopicItem, idx: number) {
    return (
      <button
        key={topic.id}
        type="button"
        disabled={isBusy || refreshingTopics}
        onClick={() => onPickStarterTopic(topic)}
        style={{ animationDelay: `${idx * 38}ms` }}
        className={`topic-card ${shouldAnimateWelcome ? 'ui-stagger-in' : ''}`}
        title={topic.description}
      >
        <TopicIcon id={topic.id} label={`${topic.title} ${topic.tag}`} />
        <span className="min-w-0">
          <span className="block text-sm font-medium leading-snug">{topic.title}</span>
          <span className="mt-1 block text-xs text-muted-foreground">{topic.tag}</span>
        </span>
        <ArrowUpRight aria-hidden className="topic-arrow ml-auto size-4 shrink-0" />
      </button>
    );
  }

  const inlineComposer = welcome && !isTouchMobile;
  const composer = (
    <div
      className={inlineComposer ? 'inline-composer' : `relative shrink-0 ${
        isMobileKeyboardOpen
          ? 'bg-[var(--bg-canvas)] px-2 pt-1 pb-[2px] sm:px-5'
          : 'bg-gradient-to-t from-[var(--bg-canvas)] via-[var(--bg-canvas)]/95 to-transparent px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5 sm:pb-4'
      }`}
    >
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
      <div
        className={`mx-auto max-w-[740px] ${
          isMobileKeyboardOpen ? 'space-y-1.5' : 'space-y-2.5'
        }`}
      >
        {/* Quick Socratic Action Strip (Single-row, lightweight, non-duplicative) */}
        {messages.length > 0 && !isMobileKeyboardOpen && (
          <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto pb-0.5">
            {SOCRATIC_QUICK_ACTIONS.filter((a) => a.id !== 'visualize').map((action) => (
              <button
                key={action.id}
                type="button"
                disabled={isBusy}
                onClick={() => {
                  if (selected === 'feynman' && action.id === 'unsure') {
                    onSendMessage(zh ? '请换一种更简单的类比，再让我复述。' : 'Use a simpler analogy, then ask me to explain it back.');
                  } else if (selected === 'feynman' && action.id === 'exercise') {
                    onSendMessage(zh ? '请先解释一个小实验的原理，再带我在终端验证。' : 'Explain a small experiment, then guide me through it in the terminal.');
                  } else {
                    onSendMessage(action.prompt[locale]);
                  }
                }}
                className="ui-press shrink-0 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-45"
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
          selectedTutor={selected}
          onChooseTutor={props.onChooseTutor}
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
          onRefreshModels={onRefreshModels}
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
          isTouchMobile={isTouchMobile}
          isMobileKeyboardOpen={isMobileKeyboardOpen}
          voiceStatus={voiceStatus}
          onVoiceStatusChange={onVoiceStatusChange}
        />
      </div>
    </div>
  );

  return (
    <main className="relative flex h-full min-w-0 flex-1 flex-col bg-[var(--bg-canvas)]">
      {/* Screen reader polite announcement on turn completion */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      <header className={`workspace-header ${welcome ? 'hidden lg:flex' : 'flex'}`}>
        <div className="flex min-w-0 items-center gap-2">
          {!desktopSidebarOpen && (
            <Button className="hidden lg:flex" icon={<PanelLeftOpen />} variant="ghost"
              onClick={onToggleDesktopSidebar} aria-label={t.showSidebar} />
          )}
          {session ? <TopicIcon label={session.title} compact /> : (
            <PanelsTopLeft aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="truncate text-sm font-medium" title={session?.title}>
            {session ? formatSessionDisplayTitle(session.title) : zh ? '学习工作台' : 'Workspace'}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {messages.length > 0 && (
            <Tooltip content={t.exportNotes}>
              <Button icon={<Download />} variant="ghost" onClick={onExportNotes} aria-label={t.exportNotes} />
            </Tooltip>
          )}
          <div className="hidden items-center gap-1 lg:flex">
            <Tooltip content={t.profileBtnTitle}>
              <Button icon={<UserCog />} variant="ghost" aria-label={t.profileBtnLabel} onClick={onOpenProfileModal} />
            </Tooltip>
            <Button variant="ghost" onClick={onToggleTheme} icon={theme === 'dark' ? <Sun /> : <Moon />}
              aria-label={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme} />
            <Button variant="ghost" size="sm" onClick={onToggleLocale}
              title={zh ? 'Switch to English' : '切换为中文'}>{zh ? 'EN' : '中文'}</Button>
            <span className="mx-2 h-4 w-px bg-border" />
            <Button variant={desktopLabOpen ? 'primary' : 'secondary'} size="sm"
              icon={desktopLabOpen ? <PanelRightClose /> : <Terminal />}
              title={desktopLabOpen ? t.collapseLab : t.showLab}
              aria-label={desktopLabOpen ? t.collapseLab : t.showLab} aria-expanded={desktopLabOpen}
              onClick={onToggleDesktopLab}>
              <span className="hidden @min-[500px]/workspace:inline">{zh ? '实践终端' : 'Linux lab'}</span>
            </Button>
          </div>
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
        className={`@container relative min-h-0 flex-1 overflow-y-auto px-3.5 py-4 sm:px-5 sm:py-6 ${welcome ? 'start-page' : ''}`}
      >
        <div className="mx-auto w-full max-w-[740px] space-y-6">
          {welcome && (
            <div className="welcome">
              <div className="intro">
                <StudyBook />
                <h1>{t.welcomeTitle}</h1>
                <p>{t.welcomeSubtitle}</p>
              </div>
              {inlineComposer && composer}
              <div className="flex items-center justify-between gap-1 pb-3 pt-6">
                <h2 className="flex min-w-0 items-center gap-2 pl-1 text-sm font-medium">
                  <Compass className="size-4 shrink-0 text-[var(--accent-ink)]" aria-hidden />
                  {aiTopics?.length ? t.topicsAiBadge : zh ? '推荐主题' : 'Suggested topics'}
                </h2>
                <div className="flex items-center gap-1">
                  {!!aiTopics?.length && (
                    <Button variant="quiet" size="sm" disabled={refreshingTopics} onClick={onResetTopics}>
                      {t.topicsResetDefaultBtn}
                    </Button>
                  )}
                  <Popover
                    open={topicPicker}
                    onOpenChange={setTopicPicker}
                    aria-label={t.topicsRefreshBtn}
                    align="end"
                    className="w-80 max-w-[90vw]"
                    trigger={
                      <Button icon={<SlidersHorizontal />} size="sm" variant="ghost" disabled={isBusy || refreshingTopics}
                        loading={refreshingTopics}>
                        {refreshingTopics ? t.topicsRefreshingBtn : zh ? '定制主题' : 'Customize'}
                      </Button>
                    }
                  >
                    <form className="space-y-3" onSubmit={event => {
                      event.preventDefault();
                      if (refreshingTopics || isBusy) return;
                      setTopicPicker(false);
                      onRefreshTopics();
                    }}>
                      <label htmlFor="topic-focus" className="block text-sm font-medium">
                        {zh ? '想探索哪个方向？' : 'Choose an area to explore'}
                      </label>
                      <Input id="topic-focus" value={topicFocusDomain} placeholder={t.topicsDomainPlaceholder}
                        onChange={event => onTopicFocusDomainChange(event.target.value)} />
                      <Button type="submit" className="w-full">{t.topicsRefreshBtn}</Button>
                    </form>
                  </Popover>
                </div>
              </div>
              <div aria-busy={refreshingTopics} className={refreshingTopics ? 'opacity-50' : ''}>
                <div className="topic-grid">{displayedTopics.slice(0, 4).map(renderTopic)}</div>
                {displayedTopics.length > 4 && (
                  <div className="more-topics" inert={!allTopics}>
                    <div>
                      <div className="topic-grid">{displayedTopics.slice(4).map(renderTopic)}</div>
                    </div>
                  </div>
                )}
              </div>
              {displayedTopics.length > 4 && (
                <button
                  type="button"
                  aria-expanded={allTopics}
                  onClick={() => setAllTopics(value => !value)}
                  className="ui-press mx-auto mt-3 flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                >
                  {allTopics ? (zh ? '收起' : 'Show fewer') : (zh ? '查看全部主题' : 'View all topics')}
                  <ChevronDown className={`size-3.5 motion-safe:transition-transform motion-safe:duration-300 ${allTopics ? 'rotate-180' : ''}`} />
                </button>
              )}
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              {msg.role === 'user' ? (
                <div className={`min-w-0 space-y-1 ${edit?.id === msg.id ? 'w-full' : 'max-w-[85%]'}`}>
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
                  {edit?.id === msg.id ? (
                    <form className="rounded-2xl bg-[var(--bg-surface)] p-3 ring-1 ring-[var(--hairline-strong)]"
                      onSubmit={event => { event.preventDefault(); void submitEdit(); }}>
                      <textarea autoFocus aria-label={zh ? '编辑消息' : 'Edit message'}
                        className="max-h-72 min-h-20 w-full resize-y bg-transparent px-1 text-[15px] leading-relaxed text-[var(--ink-primary)] outline-none"
                        rows={Math.min(10, 2 + edit.text.split('\n').length)}
                        value={edit.text} disabled={savingEdit}
                        onChange={e => setEdit({ ...edit, text: e.target.value })}
                        onKeyDown={e => {
                          if (e.nativeEvent.isComposing) return;
                          if (e.key === 'Escape') setEdit(null);
                          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.currentTarget.form?.requestSubmit();
                        }} />
                      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
                        <span className="mr-auto text-[var(--ink-muted)]">
                          {zh ? '重新发送会删除这条消息之后的所有对话。' : 'Resending deletes all later messages.'}
                        </span>
                        <button type="button" className="ui-press rounded-xl px-3 py-2 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)]"
                          disabled={savingEdit} onClick={() => setEdit(null)}>{zh ? '取消' : 'Cancel'}</button>
                        <button type="submit" disabled={!edit.text.trim() || savingEdit || !!streaming || isBusy}
                          className="ui-press rounded-xl bg-[var(--accent)] px-3 py-2 font-medium text-[var(--accent-on-solid)] disabled:opacity-40">
                          {zh ? '重新发送' : 'Resend'}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="rounded-2xl rounded-br-md bg-[var(--accent-soft)] px-4 py-2.5 text-[14.5px] leading-relaxed whitespace-pre-wrap break-words text-[var(--ink-primary)]">
                        {msg.content}
                      </div>
                      <SettledMessageActions locale={locale} content={msg.content}
                        editDisabled={isBusy || !!streaming || savingEdit || !!edit}
                        onEdit={() => setEdit({ id: msg.id, text: msg.content, lastId: lastMessageId! })} />
                    </>
                  )}
                </div>
              ) : (
                <article className="w-full min-w-0 max-w-full">
                  <div className="mb-3 flex items-center gap-2 text-[13px] text-muted-foreground">
                    <LabMark className="size-6 shrink-0" />
                    <span className="font-semibold text-[var(--ink-secondary)]">
                      {tutors[msg.tutorId ?? 'socrates'][locale]}
                      {session?.tutorSelectionReason && msg.id === messages.find(m => m.role === 'assistant')?.id && (
                        <span className="ml-2 font-normal">{reason}</span>
                      )}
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
                  <div className="min-w-0 max-w-full pl-0.5">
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
                  {msg.id === lastMessageId && !streaming && session?.depthConfirmed && selected !== 'auto' && (
                    <button
                      className="ui-press mt-2 rounded-lg px-1.5 py-1 text-xs text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-ink)]"
                      disabled={isBusy}
                      onClick={() => selected === 'socrates'
                        ? props.onChooseTutor('feynman', zh ? '请换个直观的例子解释当前难点。' : 'Explain this with a concrete example.')
                        : props.onChooseTutor('socrates', zh ? '请用一个问题检查我对当前概念的理解。' : 'Test my understanding with one question.')}
                    >
                      {selected === 'socrates'
                        ? (zh ? '让费曼讲解' : 'Ask Feynman to explain')
                        : (zh ? '让苏格拉底检查理解' : 'Check with Socrates')}
                    </button>
                  )}
                  <SettledMessageActions
                    locale={locale}
                    content={msg.content}
                    speaking={speech.playing === msg.id}
                    onSpeak={() => void speech.toggle(msg.id, msg.content)}
                    canRetry={msg.id === lastAssistantId && !streaming}
                    onRetry={onRetryLastTurn}
                  />
                </article>
              )}
            </div>
          ))}

          {/* Active Streaming Assistant Document Stream */}
          {streaming && (
            <article className="flex w-full min-w-0 max-w-full flex-col items-start" aria-busy={!streaming.isDone}>
              <div className="mb-3 flex items-center gap-2 text-[13px] text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 rounded-full bg-[var(--accent)] ${
                    reducedMotion ? '' : 'animate-pulse'
                  }`}
                />
                <span className="font-medium text-[var(--ink-primary)]">{session?.activeTutorId ? tutors[session.activeTutorId][locale] : t.tutorRoleName}</span>
                {agentStatusDetail && (
                  <span className="text-[var(--ink-muted)]">{agentStatusDetail}</span>
                )}
              </div>
              <div className="w-full min-w-0 max-w-full">
                {streaming.thinking && streaming.isDone && (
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
                <div className="relative min-h-[2.5rem] min-w-0 max-w-full pl-0.5">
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

      {!inlineComposer && composer}
    </main>
  );
}
