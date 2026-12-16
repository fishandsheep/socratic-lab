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
  Languages,
  Loader2,
  Moon,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  SendToBack,
  Sparkles,
  Sun,
  Terminal,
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
  Locale,
  MessageRecord,
  SessionRecord,
  ToolCallRecord,
  TutorMode,
  UsageInfo,
} from '../../shared/types.js';
import { SOCRATIC_QUICK_ACTIONS, STARTER_TOPICS } from '../../shared/socratic.js';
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
  onSendMessage: (text: string) => void;
  onRetryLastTurn: () => void;
  onStreamingSettled: () => void;
  onPickStarterTopic: (prompt: string) => void;
  onSendLastRunOutput: () => void;
  onDismissLastRun: () => void;
  onDiagnoseLabSetup: () => void;
  onDismissLabSetupNotice: () => void;
  onCancelTurn: () => void;
  onResolveApproval: (approvalId: string, optionId: string) => Promise<void>;
  onRunInTerminal: (command: string) => void;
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
    <div className="mb-2.5 rounded-xl border border-zinc-800/90 bg-zinc-900/50">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] font-medium text-zinc-400 hover:text-zinc-200"
      >
        {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        <Brain className="h-3.5 w-3.5 text-amber-400/80" />
        <span>{streaming && !isDone ? t.thinkingActive : t.reasoningTrace}</span>
      </button>
      {open && (
        <div className="max-h-48 overflow-y-auto border-t border-zinc-800/70 px-3 py-2 font-mono text-[11px] whitespace-pre-wrap text-zinc-400">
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
    <div className="mb-2.5 space-y-1.5">
      {toolCalls.map((tc) => {
        const expanded = expandedId === tc.id;
        const isActiveTool = tc.status === 'running' || tc.status === 'pending';
        return (
          <div
            key={tc.id}
            className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/60 text-xs"
          >
            <button
              type="button"
              onClick={() => setExpandedId(expanded ? null : tc.id)}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-zinc-900"
            >
              {isActiveTool ? (
                <Loader2
                  className={`h-3.5 w-3.5 shrink-0 text-amber-400 ${
                    reducedMotion ? '' : 'animate-spin'
                  }`}
                />
              ) : tc.status === 'completed' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : (
                <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
              )}
              <Wrench className="h-3 w-3 shrink-0 text-zinc-500" />
              <span className="truncate font-mono text-[11px] text-zinc-200">{tc.title}</span>
              <span className="ml-auto shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                {tc.status}
              </span>
            </button>
            {expanded && (tc.input || tc.output) && (
              <div className="space-y-1.5 border-t border-zinc-800 bg-zinc-950/70 p-2.5 font-mono text-[11px]">
                {tc.input && (
                  <div>
                    <div className="mb-0.5 text-[10px] uppercase text-zinc-500">Input</div>
                    <pre className="max-h-32 overflow-auto whitespace-pre-wrap text-zinc-300">
                      {tc.input}
                    </pre>
                  </div>
                )}
                {tc.output && (
                  <div>
                    <div className="mb-0.5 text-[10px] uppercase text-zinc-500">Output</div>
                    <pre className="max-h-36 overflow-auto whitespace-pre-wrap text-zinc-400">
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
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard may be unavailable
    }
  }

  return (
    <div className="stream-actions-fade mt-1.5 flex items-center gap-1.5 pl-1">
      <button
        type="button"
        onClick={() => void handleCopy()}
        className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
      >
        {copied ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
        <span>{copied ? t.copied : t.copy}</span>
      </button>
      {canRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
        >
          <RotateCcw className="h-3 w-3" />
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

  return (
    <main className="relative flex h-full min-w-0 flex-1 flex-col bg-zinc-950">
      {/* Screen reader polite announcement on turn completion */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Aligned h-12 Minimal Top Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-zinc-800/70 bg-zinc-950/95 px-4">
        <div className="flex min-w-0 items-center gap-2">
          {!desktopSidebarOpen && (
            <button
              type="button"
              onClick={onToggleDesktopSidebar}
              title={t.showSidebar}
              aria-label={t.showSidebar}
              className="hidden h-7 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 lg:inline-flex"
            >
              <PanelLeftOpen className="h-4 w-4" />
              <span>{t.appName}</span>
            </button>
          )}
          {session && (
            <div className="truncate text-[13px] font-medium text-zinc-300">
              {session.title}
            </div>
          )}
        </div>

        {/* Calm Segmented Mode Toggle + Whisper Ghost Icon Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex items-center rounded-xl border border-zinc-800/80 bg-zinc-900/70 p-0.5 text-[11px]">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onChangeTutorMode('socratic')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                activeTutorMode === 'socratic'
                  ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <Compass
                className={`h-3 w-3 ${
                  activeTutorMode === 'socratic' ? 'text-amber-400' : 'text-zinc-500'
                }`}
              />
              <span>{t.socraticMode}</span>
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onChangeTutorMode('direct')}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-medium transition ${
                activeTutorMode === 'direct'
                  ? 'bg-zinc-800 text-zinc-100 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              <span>{t.directMode}</span>
            </button>
          </div>

          {messages.length > 0 && (
            <button
              type="button"
              onClick={onExportNotes}
              title={t.exportNotes}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            title={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme}
            aria-label={theme === 'dark' ? t.switchToLightTheme : t.switchToDarkTheme}
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            type="button"
            onClick={onToggleLocale}
            title={locale === 'zh' ? 'Switch to English' : '切换为中文'}
            className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100"
          >
            <Languages className="h-3.5 w-3.5 text-zinc-500" />
            <span>{locale === 'zh' ? 'EN' : '中文'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDesktopLab}
            title={desktopLabOpen ? t.collapseLab : t.showLab}
            className="hidden h-7 items-center gap-1 rounded-lg px-2 text-[11px] text-zinc-400 transition hover:bg-zinc-900 hover:text-zinc-100 lg:inline-flex"
          >
            {desktopLabOpen ? (
              <PanelRightClose className="h-4 w-4" />
            ) : (
              <>
                <PanelRightOpen className="h-4 w-4 text-emerald-400" />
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

      {/* Agent Not Installed Notice */}
      {currentAgent && !currentAgent.installed && (
        <div className="border-b border-amber-500/30 bg-amber-950/25 px-4 py-2 text-xs text-amber-200">
          <strong>{currentAgent.name}</strong> {t.notInstalledBanner}{' '}
          {currentAgent.notes}
        </div>
      )}

      {/* AI Auto-Provisioning Banner */}
      {labSetupNotice && (
        <div
          className={`flex items-center justify-between gap-2 border-b px-4 py-1.5 text-xs ${
            labSetupNotice.status === 'error'
              ? 'border-amber-500/35 bg-amber-950/25 text-amber-200'
              : 'border-emerald-500/25 bg-emerald-950/20 text-emerald-200'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2">
            {labSetupNotice.status === 'active' ? (
              <Loader2
                className={`h-3.5 w-3.5 shrink-0 text-emerald-400 ${
                  reducedMotion ? '' : 'animate-spin'
                }`}
              />
            ) : labSetupNotice.status === 'error' ? (
              <XCircle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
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
                  className="rounded-md bg-amber-500 px-2 py-0.5 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  {t.labDiagnoseBtn}
                </button>
              )}
              <button
                type="button"
                onClick={onDismissLabSetupNotice}
                className="rounded p-0.5 text-amber-300/80 hover:bg-amber-500/20"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between gap-2 border-b border-red-500/30 bg-red-950/30 px-4 py-2 text-xs text-red-200">
          <span className="truncate">{errorBanner}</span>
          <button
            type="button"
            onClick={onDismissError}
            className="rounded p-0.5 text-red-300 hover:bg-red-500/20"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Messages Area */}
      <div
        ref={scrollContainerRef}
        onScroll={handleScroll}
        className="relative min-h-0 flex-1 overflow-y-auto px-4 py-5"
      >
        <div className="mx-auto max-w-3xl space-y-5">
          {messages.length === 0 && !streaming && (
            <div className="py-2">
              <div className="mb-5 px-1">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-zinc-800/90 bg-zinc-900/70 px-2.5 py-0.5 text-[11px] font-medium text-zinc-400">
                  <Compass className="h-3 w-3 text-amber-400/90" />
                  <span>{t.welcomeBadge}</span>
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
                  {t.welcomeTitle}
                </h2>
                <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-zinc-400">
                  {t.welcomeSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {STARTER_TOPICS.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    disabled={isBusy}
                    onClick={() => onPickStarterTopic(topic.prompt[locale])}
                    className="group rounded-xl border border-zinc-800/70 bg-zinc-900/30 p-3 text-left transition hover:border-zinc-700 hover:bg-zinc-900/75"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-medium text-zinc-100 transition group-hover:text-white">
                        {topic.title[locale]}
                      </div>
                      <span className="shrink-0 text-[10px] font-medium text-zinc-500 transition group-hover:text-zinc-400">
                        {topic.tag[locale]}
                      </span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-500 transition group-hover:text-zinc-400">
                      {topic.description[locale]}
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
                <div className="max-w-[88%] space-y-1.5">
                  {msg.terminalContext && (
                    <details className="rounded-xl border border-emerald-500/25 bg-emerald-950/20 px-3 py-1.5 text-[11px] text-emerald-300">
                      <summary className="flex cursor-pointer items-center gap-1.5 font-medium">
                        <Terminal className="h-3 w-3" />
                        {t.attachedOutputTitle}
                      </summary>
                      <pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-950/90 p-2 font-mono text-[11px] text-zinc-300">
                        {msg.terminalContext}
                      </pre>
                    </details>
                  )}
                  <div className="rounded-2xl rounded-tr-sm border border-zinc-800 bg-zinc-900/90 px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap text-zinc-100">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div className="w-full max-w-[96%]">
                  <div className="mb-1.5 flex items-center gap-2 text-[11px] text-zinc-500">
                    <span className="font-medium text-zinc-400">{t.tutorRoleName}</span>
                    {msg.usage?.totalTokens && (
                      <span className="font-mono text-[10px] text-zinc-600">
                        {msg.usage.totalTokens.toLocaleString()} tok
                      </span>
                    )}
                  </div>
                  {msg.thinking && <ThinkingBlock locale={locale} thinking={msg.thinking} />}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <ToolCallsList toolCalls={msg.toolCalls} />
                  )}
                  <div className="rounded-2xl rounded-tl-sm border border-zinc-800/60 bg-zinc-900/30 px-4 py-3">
                    <MarkdownMessage
                      locale={locale}
                      content={msg.content}
                      onRunInTerminal={onRunInTerminal}
                    />
                  </div>
                  <SettledMessageActions
                    locale={locale}
                    content={msg.content}
                    canRetry={msg.id === lastAssistantId && !streaming}
                    onRetry={onRetryLastTurn}
                  />
                </div>
              )}
            </div>
          ))}

          {/* Active Streaming Assistant Bubble */}
          {streaming && (
            <div className="flex flex-col items-start" aria-busy={!streaming.isDone}>
              <div className="mb-1.5 flex items-center gap-2 text-[11px] text-zinc-500">
                <span className="font-medium text-zinc-300">{t.tutorRoleName}</span>
                {agentStatusDetail && (
                  <span className="text-zinc-500">{agentStatusDetail}</span>
                )}
              </div>
              <div className="w-full max-w-[96%]">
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
                <div className="relative min-h-[2.75rem] rounded-2xl rounded-tl-sm border border-zinc-800/60 bg-zinc-900/30 px-4 py-3">
                  <WaitRose
                    waiting={!streaming.content && !streaming.isDone}
                    label={t.thinkingWaitLabel}
                  />
                  {streaming.content && (
                    <MarkdownMessage
                      locale={locale}
                      content={streaming.content}
                      onRunInTerminal={onRunInTerminal}
                      streaming
                      isDone={Boolean(streaming.isDone)}
                      replayKey={streaming.replayKey ?? streaming.messageId}
                      onSettled={onStreamingSettled}
                    />
                  )}
                </div>
              </div>
            </div>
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

      {/* Floating Jump to Latest button when scrolled up */}
      {showJumpLatest && (messages.length > 0 || streaming) && (
        <div className="pointer-events-none absolute right-0 bottom-40 left-0 z-20 flex justify-center">
          <button
            type="button"
            onClick={jumpToLatest}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-zinc-700/90 bg-zinc-900/95 px-3 py-1.5 text-[11px] font-medium text-zinc-200 shadow-lg backdrop-blur transition hover:border-amber-500/40 hover:text-amber-300"
          >
            <ArrowDown className="h-3.5 w-3.5" />
            <span>{t.jumpToLatest}</span>
          </button>
        </div>
      )}

      {/* Floating Composer Footer (borderless soft transition) */}
      <div className="bg-gradient-to-t from-zinc-950 via-zinc-950/95 to-transparent px-4 pt-2 pb-4">
        <div className="mx-auto max-w-3xl space-y-2">
          {/* Quick Socratic Action Chips */}
          {messages.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {SOCRATIC_QUICK_ACTIONS.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => onSendMessage(action.prompt[locale])}
                  className="rounded-full border border-zinc-800/70 bg-zinc-900/45 px-2.5 py-1 text-[11px] text-zinc-400 transition hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-200 disabled:opacity-50"
                >
                  {action.label[locale]}
                </button>
              ))}
            </div>
          )}

          {/* Closed-loop banner right after user clicked "Run in Lab" */}
          {lastRunCommand && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-1.5 text-xs text-amber-200">
              <div className="flex min-w-0 items-center gap-2">
                <Terminal className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span className="truncate">
                  {t.lastRunPrompt}:{' '}
                  <code className="font-mono text-[11px] text-amber-300">
                    {lastRunCommand.split('\n')[0].slice(0, 48)}
                  </code>
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={onSendLastRunOutput}
                  className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:opacity-50"
                >
                  <SendToBack className="h-3 w-3" />
                  {t.sendLastRunToTutor}
                </button>
                <button
                  type="button"
                  onClick={onDismissLastRun}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Explicitly attached Terminal Output preview */}
          {attachedTerminalOutput && (
            <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-xs text-emerald-200">
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex items-center gap-1.5 font-medium text-emerald-300">
                  <Terminal className="h-3.5 w-3.5" />
                  {t.attachedNextBanner}
                </div>
                <pre className="max-h-20 overflow-hidden text-ellipsis whitespace-pre-wrap font-mono text-[11px] text-zinc-300">
                  {attachedTerminalOutput.slice(-360)}
                </pre>
              </div>
              <button
                type="button"
                onClick={onClearAttachedTerminal}
                className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Modern Agent-Themed Composer with Popover Selectors */}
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
            onSendMessage={onSendMessage}
            onCancelTurn={onCancelTurn}
          />
        </div>
      </div>
    </main>
  );
}
