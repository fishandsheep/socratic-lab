import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Download,
  Languages,
  Loader2,
  PackagePlus,
  PanelRightClose,
  PanelRightOpen,
  Send,
  SendToBack,
  Sparkles,
  Square,
  Terminal,
  Wrench,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AgentDescriptor,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  ApprovalRequest,
  LabEnvironmentState,
  LabPresetId,
  Locale,
  MessageRecord,
  SessionRecord,
  ToolCallRecord,
  TutorMode,
  UsageInfo,
} from '../../shared/types.js';
import { SOCRATIC_QUICK_ACTIONS, STARTER_TOPICS } from '../../shared/socratic.js';
import { LAB_PRESETS, MESSAGES } from '../i18n.js';
import { MarkdownMessage } from './MarkdownMessage.js';
import { ApprovalCard } from './ApprovalCard.js';
import { SkillMapBar } from './SkillMapBar.js';

export interface StreamingDraft {
  messageId: string;
  content: string;
  thinking: string;
  toolCalls: ToolCallRecord[];
  usage: UsageInfo | null;
}

interface TutorPaneProps {
  locale: Locale;
  onToggleLocale: () => void;
  session: SessionRecord | null;
  messages: MessageRecord[];
  streaming: StreamingDraft | null;
  pendingApprovals: ApprovalRequest[];
  agents: AgentDescriptor[];
  availableModels: AgentModelOption[];
  probingModels: boolean;
  agentLiveStatus: AgentStatusState;
  agentStatusDetail: string | null;
  errorBanner: string | null;
  draftInput: string;
  attachedTerminalOutput: string | null;
  autoAttachTerminal: boolean;
  terminalLineCount: number;
  labEnv: LabEnvironmentState;
  suggestedPreset: LabPresetId | null;
  lastRunCommand: string | null;
  onDraftInputChange: (val: string) => void;
  onClearAttachedTerminal: () => void;
  onToggleAutoAttachTerminal: () => void;
  onChangeAgent: (agentId: AgentId) => void;
  onChangeModel: (modelId: string) => void;
  onChangeTutorMode: (mode: TutorMode) => void;
  onSendMessage: (text: string) => void;
  onPickStarterTopic: (prompt: string, preset: LabPresetId) => void;
  onInstallSuggestedPreset: (preset: LabPresetId) => void;
  onSendLastRunOutput: () => void;
  onDismissLastRun: () => void;
  onCancelTurn: () => void;
  onResolveApproval: (approvalId: string, optionId: string) => Promise<void>;
  onRunInTerminal: (command: string) => void;
  onExportNotes: () => void;
  onDismissError: () => void;
  desktopLabOpen: boolean;
  onToggleDesktopLab: () => void;
}

function ThinkingBlock({
  locale,
  thinking,
  streaming,
}: {
  locale: Locale;
  thinking: string;
  streaming?: boolean;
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
        <span>{streaming ? t.thinkingActive : t.reasoningTrace}</span>
      </button>
      {open && (
        <div className="max-h-48 overflow-y-auto border-t border-zinc-800/70 px-3 py-2 font-mono text-[11px] whitespace-pre-wrap text-zinc-400">
          {thinking}
        </div>
      )}
    </div>
  );
}

function ToolCallsList({ toolCalls }: { toolCalls: ToolCallRecord[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  if (!toolCalls || toolCalls.length === 0) return null;

  return (
    <div className="mb-2.5 space-y-1.5">
      {toolCalls.map((tc) => {
        const expanded = expandedId === tc.id;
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
              {tc.status === 'running' || tc.status === 'pending' ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-amber-400" />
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
                      {tc.output}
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

export function TutorPane(props: TutorPaneProps) {
  const {
    locale,
    onToggleLocale,
    session,
    messages,
    streaming,
    pendingApprovals,
    agents,
    availableModels,
    probingModels,
    agentLiveStatus,
    agentStatusDetail,
    errorBanner,
    draftInput,
    attachedTerminalOutput,
    autoAttachTerminal,
    terminalLineCount,
    labEnv,
    suggestedPreset,
    lastRunCommand,
    onDraftInputChange,
    onClearAttachedTerminal,
    onToggleAutoAttachTerminal,
    onChangeAgent,
    onChangeModel,
    onChangeTutorMode,
    onSendMessage,
    onPickStarterTopic,
    onInstallSuggestedPreset,
    onSendLastRunOutput,
    onDismissLastRun,
    onCancelTurn,
    onResolveApproval,
    onRunInTerminal,
    onExportNotes,
    onDismissError,
    desktopLabOpen,
    onToggleDesktopLab,
  } = props;

  const t = MESSAGES[locale];
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, streaming?.content, streaming?.thinking, pendingApprovals.length]);

  const currentAgent = agents.find((a) => a.id === session?.agentId);
  const isBusy = Boolean(streaming);

  const statusColor =
    agentLiveStatus === 'busy'
      ? 'bg-amber-400 animate-pulse'
      : agentLiveStatus === 'connected'
        ? 'bg-emerald-400'
        : agentLiveStatus === 'available'
          ? 'bg-sky-400'
          : 'bg-red-400';

  const suggestedPresetDef =
    suggestedPreset && !labEnv.activePresets.includes(suggestedPreset) && labEnv.distro === 'alpine'
      ? LAB_PRESETS.find((p) => p.id === suggestedPreset) ?? null
      : null;

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isBusy && draftInput.trim()) {
        onSendMessage(draftInput);
      }
    }
  }

  return (
    <main className="flex h-full min-w-0 flex-1 flex-col bg-zinc-950">
      {/* Top Control Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-zinc-950/95 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          {/* Agent Selector */}
          <div className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1">
            <span
              className={`h-2 w-2 rounded-full ${statusColor}`}
              title={agentStatusDetail ?? agentLiveStatus}
            />
            <Bot className="h-3.5 w-3.5 text-zinc-400" />
            <select
              value={session?.agentId ?? 'antigravity'}
              disabled={isBusy}
              onChange={(e) => onChangeAgent(e.target.value as AgentId)}
              className="bg-transparent text-xs font-medium text-zinc-100 outline-none disabled:opacity-60"
              aria-label="Select local AI agent"
            >
              {agents.map((ag) => (
                <option key={ag.id} value={ag.id} className="bg-zinc-900 text-zinc-100">
                  {ag.name} {!ag.installed ? `(${t.notInstalled})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Model Selector */}
          {availableModels.length > 0 ? (
            <select
              value={
                session?.modelId ??
                currentAgent?.defaultModelId ??
                availableModels[0]?.id ??
                ''
              }
              disabled={isBusy}
              onChange={(e) => onChangeModel(e.target.value)}
              className="max-w-[190px] truncate rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-300 outline-none focus:border-zinc-600 disabled:opacity-60"
              aria-label="Select model"
            >
              {availableModels.map((m) => (
                <option key={m.id} value={m.id} className="bg-zinc-900 text-zinc-100">
                  {m.name}
                </option>
              ))}
            </select>
          ) : (
            probingModels && (
              <span className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900/70 px-2 py-1 text-[11px] text-zinc-400">
                <Loader2 className="h-3 w-3 animate-spin" />
                {t.probingModels}
              </span>
            )
          )}
        </div>

        {/* Mode Toggle + Export + Language Toggle + Desktop Lab Toggle */}
        <div className="flex items-center gap-1.5">
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onExportNotes}
              title={t.exportNotes}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
            >
              <Download className="h-3.5 w-3.5 text-zinc-400" />
              <span className="hidden xl:inline">{t.exportNotes}</span>
            </button>
          )}
          <div className="flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px]">
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onChangeTutorMode('socratic')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                (session?.tutorMode ?? 'socratic') === 'socratic'
                  ? 'bg-amber-500 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Compass className="h-3 w-3" />
              {t.socraticMode}
            </button>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => onChangeTutorMode('direct')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition ${
                session?.tutorMode === 'direct'
                  ? 'bg-zinc-700 text-zinc-100'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {t.directMode}
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleLocale}
            title={locale === 'zh' ? 'Switch to English' : '切换为中文'}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
          >
            <Languages className="h-3.5 w-3.5 text-amber-400" />
            <span>{locale === 'zh' ? 'EN' : '中文'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleDesktopLab}
            title={desktopLabOpen ? t.collapseLab : t.showLab}
            className="hidden items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1.5 text-[11px] text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100 lg:inline-flex"
          >
            {desktopLabOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <>
                <PanelRightOpen className="h-3.5 w-3.5 text-emerald-400" />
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

      {/* Agent Notice / Suggested Lab Toolkit / Error Banner */}
      {currentAgent && !currentAgent.installed && (
        <div className="border-b border-amber-500/30 bg-amber-950/25 px-4 py-2 text-xs text-amber-200">
          <strong>{currentAgent.name}</strong> {t.notInstalledBanner}{' '}
          {currentAgent.notes}
        </div>
      )}

      {suggestedPresetDef && labEnv.ready && (
        <div className="flex items-center justify-between gap-2 border-b border-emerald-500/25 bg-emerald-950/20 px-4 py-2 text-xs text-emerald-200">
          <div className="flex items-center gap-2 truncate">
            <PackagePlus className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">
              {t.labSuggestInstall} <strong>{suggestedPresetDef.label[locale]}</strong> (
              {suggestedPresetDef.packages.join(', ')})
            </span>
          </div>
          <button
            type="button"
            onClick={() => onInstallSuggestedPreset(suggestedPresetDef.id)}
            className="shrink-0 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-emerald-400"
          >
            {t.labInstallNow}
          </button>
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
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5">
        <div className="mx-auto max-w-3xl space-y-5">
          {messages.length === 0 && !streaming && (
            <div className="py-8">
              <div className="mb-6 rounded-2xl border border-zinc-800/90 bg-zinc-900/40 p-6">
                <div className="mb-2 inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  <Compass className="h-3 w-3" />
                  {t.welcomeBadge}
                </div>
                <h2 className="text-xl font-semibold tracking-tight text-zinc-100">
                  {t.welcomeTitle}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-zinc-400">
                  {t.welcomeSubtitle}
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {STARTER_TOPICS.map((topic) => {
                  const presetMeta = LAB_PRESETS.find((p) => p.id === topic.preset);
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => onPickStarterTopic(topic.prompt[locale], topic.preset)}
                      className="group rounded-xl border border-zinc-800/90 bg-zinc-900/35 p-3.5 text-left transition hover:border-amber-500/40 hover:bg-zinc-900/80"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-semibold text-zinc-100 group-hover:text-amber-300">
                          {topic.title[locale]}
                        </div>
                        {presetMeta && (
                          <span className="shrink-0 rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                            {presetMeta.label[locale]}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 line-clamp-2 text-[11px] text-zinc-400">
                        {topic.description[locale]}
                      </div>
                    </button>
                  );
                })}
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
                  <div className="rounded-2xl rounded-tr-sm border border-amber-500/20 bg-amber-500/12 px-4 py-2.5 text-sm whitespace-pre-wrap text-zinc-100">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div className="w-full max-w-[96%]">
                  <div className="mb-1.5 flex items-center gap-2 text-[11px] text-zinc-500">
                    <span className="font-medium text-zinc-300">{t.tutorRoleName}</span>
                    {msg.usage?.totalTokens && (
                      <span className="font-mono text-[10px] text-zinc-500">
                        {msg.usage.totalTokens.toLocaleString()} tok
                      </span>
                    )}
                  </div>
                  {msg.thinking && <ThinkingBlock locale={locale} thinking={msg.thinking} />}
                  {msg.toolCalls && msg.toolCalls.length > 0 && (
                    <ToolCallsList toolCalls={msg.toolCalls} />
                  )}
                  <div className="rounded-2xl rounded-tl-sm border border-zinc-800/80 bg-zinc-900/45 px-4 py-3">
                    <MarkdownMessage
                      locale={locale}
                      content={msg.content}
                      onRunInTerminal={onRunInTerminal}
                    />
                  </div>
                </div>
              )}
            </div>
          ))}

          {/* Active Streaming Assistant Bubble */}
          {streaming && (
            <div className="flex flex-col items-start">
              <div className="mb-1.5 flex items-center gap-2 text-[11px] text-amber-400">
                <Loader2 className="h-3 w-3 animate-spin" />
                <span>{agentStatusDetail || t.tutorReasoning}</span>
              </div>
              <div className="w-full max-w-[96%]">
                {streaming.thinking && (
                  <ThinkingBlock locale={locale} thinking={streaming.thinking} streaming />
                )}
                {streaming.toolCalls.length > 0 && (
                  <ToolCallsList toolCalls={streaming.toolCalls} />
                )}
                <div className="rounded-2xl rounded-tl-sm border border-amber-500/25 bg-zinc-900/60 px-4 py-3">
                  {streaming.content ? (
                    <MarkdownMessage
                      locale={locale}
                      content={streaming.content}
                      onRunInTerminal={onRunInTerminal}
                    />
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-400">
                      <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                      {t.waitingStream}
                    </span>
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

      {/* Composer Footer */}
      <div className="border-t border-zinc-800/90 bg-zinc-950 px-4 py-3">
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
                  className="rounded-full border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-50"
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

          {/* Input Box */}
          <div className="flex flex-col rounded-2xl border border-zinc-800 bg-zinc-900/70 focus-within:border-amber-500/50 focus-within:ring-2 focus-within:ring-amber-500/15">
            <textarea
              ref={textareaRef}
              rows={2}
              value={draftInput}
              onChange={(e) => onDraftInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={
                messages.length === 0
                  ? t.composerEmptyPlaceholder
                  : t.composerReplyPlaceholder
              }
              className="w-full resize-none bg-transparent px-3.5 pt-3 pb-1.5 text-sm text-zinc-100 placeholder-zinc-500 outline-none"
            />
            <div className="flex items-center justify-between px-2.5 pb-2">
              <button
                type="button"
                onClick={onToggleAutoAttachTerminal}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] transition ${
                  autoAttachTerminal
                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : 'text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200'
                }`}
              >
                <Terminal className="h-3.5 w-3.5" />
                <span>{autoAttachTerminal ? t.autoAttachOn : t.autoAttachOff}</span>
                {terminalLineCount > 0 && (
                  <span className="rounded bg-zinc-800 px-1 font-mono text-[10px] text-zinc-400">
                    {terminalLineCount}L
                  </span>
                )}
              </button>

              {isBusy ? (
                <button
                  type="button"
                  onClick={onCancelTurn}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-1.5 text-xs font-medium text-red-200 transition hover:bg-red-500/25"
                >
                  <Square className="h-3 w-3 fill-current" />
                  {t.stop}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!draftInput.trim()}
                  onClick={() => onSendMessage(draftInput)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  {t.send}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
