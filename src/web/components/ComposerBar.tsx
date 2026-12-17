import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUp,
  Brain,
  Check,
  ChevronDown,
  GitBranch,
  Loader2,
  Search,
  Square,
  Terminal,
} from 'lucide-react';
import type {
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  Locale,
} from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

const AGENT_META: Record<AgentId, { shortName: string; dot: string }> = {
  antigravity: { shortName: 'agy', dot: 'bg-sky-400' },
  opencode: { shortName: 'opencode', dot: 'bg-[var(--status-ok)]' },
  codex: { shortName: 'codex', dot: 'bg-violet-400' },
};

interface ComposerBarProps {
  locale: Locale;
  hasMessages: boolean;
  draftInput: string;
  isBusy: boolean;
  reducedMotion: boolean;
  activeAgentId: AgentId;
  activeModelId: string | null;
  activeReasoningEffort: string | null;
  activeThinkingEnabled: boolean;
  agents: AgentDescriptor[];
  availableModels: AgentModelOption[];
  availableEfforts: AgentEffortOption[];
  probingModels: boolean;
  agentLiveStatus: AgentStatusState;
  agentStatusDetail: string | null;
  autoAttachTerminal: boolean;
  terminalLineCount: number;
  onDraftInputChange: (val: string) => void;
  onChangeAgent: (agentId: AgentId) => void;
  onChangeModel: (modelId: string) => void;
  onChangeReasoningEffort: (effort: string) => void;
  onToggleThinking: () => void;
  onToggleAutoAttachTerminal: () => void;
  onQuickVisualize?: () => void;
  onSendMessage: (text: string) => void;
  onCancelTurn: () => void;
}

export function ComposerBar({
  locale,
  hasMessages,
  draftInput,
  isBusy,
  reducedMotion,
  activeAgentId,
  activeModelId,
  activeReasoningEffort,
  activeThinkingEnabled,
  agents,
  availableModels,
  availableEfforts,
  probingModels,
  agentLiveStatus,
  agentStatusDetail,
  autoAttachTerminal,
  terminalLineCount,
  onDraftInputChange,
  onChangeAgent,
  onChangeModel,
  onChangeReasoningEffort,
  onToggleThinking,
  onToggleAutoAttachTerminal,
  onQuickVisualize,
  onSendMessage,
  onCancelTurn,
}: ComposerBarProps) {
  const t = MESSAGES[locale];
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [openMenu, setOpenMenu] = useState<'model' | 'thinking' | null>(null);
  const [selectedProviderTab, setSelectedProviderTab] = useState<string | null>(null);
  const [modelQuery, setModelQuery] = useState('');

  const agentMeta = AGENT_META[activeAgentId];
  const currentAgent = agents.find((a) => a.id === activeAgentId);

  const providerGroups = useMemo(() => {
    const map = new Map<
      string,
      { id: string; name: string; models: AgentModelOption[] }
    >();
    for (const m of availableModels) {
      const pid = m.providerId || 'default';
      const pname = m.providerName || 'Default';
      const existing = map.get(pid);
      if (existing) existing.models.push(m);
      else map.set(pid, { id: pid, name: pname, models: [m] });
    }
    return Array.from(map.values());
  }, [availableModels]);

  const effectiveModelId =
    activeModelId ?? currentAgent?.defaultModelId ?? availableModels[0]?.id ?? '';
  const selectedModel =
    availableModels.find((m) => m.id === effectiveModelId) ?? availableModels[0] ?? null;

  const activeProviderId =
    (selectedProviderTab && providerGroups.some((g) => g.id === selectedProviderTab)
      ? selectedProviderTab
      : selectedModel?.providerId) ??
    providerGroups[0]?.id ??
    '';

  const visibleModels = useMemo(() => {
    const q = modelQuery.trim().toLowerCase();
    if (q) {
      return availableModels.filter(
        (m) =>
          m.displayName.toLowerCase().includes(q) ||
          m.providerName.toLowerCase().includes(q) ||
          m.id.toLowerCase().includes(q),
      );
    }
    const group = providerGroups.find((g) => g.id === activeProviderId);
    return group?.models ?? availableModels;
  }, [activeProviderId, availableModels, modelQuery, providerGroups]);

  const hasNoneEffort = availableEfforts.some((e) => e.id === 'none');
  const effectiveEffortId =
    !activeThinkingEnabled && hasNoneEffort
      ? 'none'
      : activeReasoningEffort &&
          availableEfforts.some((e) => e.id === activeReasoningEffort)
        ? activeReasoningEffort
        : currentAgent?.defaultEffort &&
            availableEfforts.some((e) => e.id === currentAgent.defaultEffort)
          ? currentAgent.defaultEffort
          : availableEfforts.find((e) => e.id === 'default')?.id ??
            availableEfforts[0]?.id ??
            '';
  const effectiveEffortObj = availableEfforts.find((e) => e.id === effectiveEffortId);

  useEffect(() => {
    setSelectedProviderTab(selectedModel?.providerId ?? null);
    setModelQuery('');
  }, [activeAgentId, selectedModel?.providerId]);

  // Auto-grow textarea smoothly (44px -> 168px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const next = Math.min(168, Math.max(44, el.scrollHeight));
    el.style.height = `${next}px`;
  }, [draftInput]);

  // Close popovers on outside click or Escape
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [openMenu]);

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isBusy && draftInput.trim()) {
        setOpenMenu(null);
        onSendMessage(draftInput);
      }
    }
  }

  const liveDotClass =
    agentLiveStatus === 'busy'
      ? `bg-[var(--status-warn)] ${reducedMotion ? '' : 'animate-pulse'}`
      : agentLiveStatus === 'unavailable' || agentLiveStatus === 'error'
        ? 'bg-[var(--status-err)]'
        : agentMeta.dot;

  const modelDisplayLabel =
    probingModels && !selectedModel
      ? t.probingModels
      : selectedModel?.displayName || selectedModel?.name || currentAgent?.name || agentMeta.shortName;
  const showAgentPrefix =
    modelDisplayLabel.trim().toLowerCase() !== agentMeta.shortName.toLowerCase();

  return (
    <div ref={rootRef} className="relative">
      {/* Popover 1: 3-Tier Agent -> Provider -> Model Selector */}
      {openMenu === 'model' && (
        <div
          role="dialog"
          aria-label="Model selector"
          className="ui-popover-up absolute bottom-full left-0 z-40 mb-2 w-[364px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--bg-elevated)] p-3 shadow-2xl ring-1 ring-[var(--hairline-strong)]"
        >
          {/* Tier 1: Agent Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-surface)] p-1">
            {agents.map((ag) => {
              const agMeta = AGENT_META[ag.id];
              const isSelected = ag.id === activeAgentId;
              return (
                <button
                  key={ag.id}
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    if (ag.id !== activeAgentId) {
                      onChangeAgent(ag.id);
                    }
                  }}
                  title={ag.name}
                  className={`ui-press flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium ${
                    isSelected
                      ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      ag.installed ? agMeta.dot : 'bg-[var(--ink-muted)]/50'
                    }`}
                  />
                  <span className="truncate tabular-nums-mono">{agMeta.shortName}</span>
                </button>
              );
            })}
          </div>

          {currentAgent && !currentAgent.installed ? (
            <div className="mt-2.5 rounded-xl bg-[var(--status-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--status-warn-ink)]">
              <strong>{currentAgent.name}</strong> {t.notInstalledBanner}
            </div>
          ) : probingModels && availableModels.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--ink-muted)]">
              <Loader2 className={`h-3.5 w-3.5 ${reducedMotion ? '' : 'animate-spin'}`} />
              <span>{t.probingModels}</span>
            </div>
          ) : (
            <>
              {/* Tier 2: Provider Filter Pills */}
              {providerGroups.length > 0 && (
                <div className="mt-2.5 flex flex-wrap items-center gap-1">
                  {providerGroups.map((pg) => {
                    const active = pg.id === activeProviderId && !modelQuery.trim();
                    return (
                      <button
                        key={pg.id}
                        type="button"
                        onClick={() => {
                          setSelectedProviderTab(pg.id);
                          setModelQuery('');
                        }}
                        className={`ui-press rounded-lg px-2.5 py-1 text-xs font-medium ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                            : 'bg-[var(--bg-surface)] text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {pg.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search input when there are many models */}
              {availableModels.length > 8 && (
                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
                  <input
                    type="text"
                    value={modelQuery}
                    onChange={(e) => setModelQuery(e.target.value)}
                    placeholder={t.modelSearchPlaceholder}
                    className="w-full rounded-lg bg-[var(--bg-surface)] py-1.5 pr-2.5 pl-8 text-xs text-[var(--ink-primary)] outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
                  />
                </div>
              )}

              {/* Tier 3: Model List */}
              <div className="mt-2 max-h-56 space-y-0.5 overflow-y-auto pr-0.5">
                {visibleModels.map((m) => {
                  const selected = m.id === effectiveModelId;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        onChangeModel(m.id);
                        setOpenMenu(null);
                      }}
                      className={`ui-press flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs ${
                        selected
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                          : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {m.displayName || m.name}
                        </div>
                        {modelQuery.trim() && (
                          <div className="truncate text-xs text-[var(--ink-muted)]">
                            {m.providerName}
                          </div>
                        )}
                      </div>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Popover 2: Thinking Mode + Reasoning Effort */}
      {openMenu === 'thinking' && (
        <div
          role="dialog"
          aria-label={t.thinkingModeTitle}
          className="ui-popover-up absolute bottom-full left-0 z-40 mb-2 w-[310px] max-w-[calc(100vw-2rem)] rounded-2xl bg-[var(--bg-elevated)] p-3.5 shadow-2xl ring-1 ring-[var(--hairline-strong)] sm:left-24"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                <Brain className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
                <span>{t.thinkingModeTitle}</span>
              </div>
              <div className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                {t.thinkingModeDesc}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={activeThinkingEnabled}
              disabled={isBusy}
              onClick={onToggleThinking}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                activeThinkingEnabled ? 'bg-[var(--accent)]' : 'bg-[var(--bg-surface-active)]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200 ${
                  activeThinkingEnabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {availableEfforts.length > 0 && (
            <div
              className={`mt-3 border-t border-[var(--hairline)] pt-3 transition-opacity ${
                activeThinkingEnabled ? 'opacity-100' : 'opacity-50'
              }`}
            >
              <div className="mb-2 text-xs font-medium text-[var(--ink-secondary)]">
                {t.effortSectionTitle}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {availableEfforts.map((eff) => {
                  const selected = eff.id === effectiveEffortId;
                  return (
                    <button
                      key={eff.id}
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        onChangeReasoningEffort(eff.id);
                        setOpenMenu(null);
                      }}
                      className={`ui-press rounded-lg px-2.5 py-1 text-xs font-medium ${
                        selected
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                          : 'bg-[var(--bg-surface)] text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {eff.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Main Unified Composer Surface (Neutral Graphite/Paper + Cobalt Focus Ring) */}
      <div
        data-agent-theme={activeAgentId}
        className="flex flex-col rounded-2xl bg-[var(--bg-surface)] ring-1 ring-transparent transition-[box-shadow,background-color] duration-200 focus-within:ring-[var(--accent-ring)]"
      >
        <textarea
          ref={textareaRef}
          rows={1}
          value={draftInput}
          onChange={(e) => onDraftInputChange(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            hasMessages ? t.composerReplyPlaceholder : t.composerEmptyPlaceholder
          }
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-base leading-relaxed text-[var(--ink-primary)] outline-none lg:text-[14.5px]"
        />

        {/* Calm Single-Line Control Bar */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
          {/* Left: Agent & Model Pill + Reasoning Pill */}
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                setOpenMenu((prev) => (prev === 'model' ? null : 'model'))
              }
              aria-expanded={openMenu === 'model'}
              aria-label="Select agent and model"
              title={
                selectedModel
                  ? `${currentAgent?.name ?? activeAgentId} · ${selectedModel.providerName} / ${selectedModel.displayName || selectedModel.name}`
                  : currentAgent?.name
              }
              className={`ui-press inline-flex min-w-0 max-w-[260px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs disabled:opacity-50 ${
                openMenu === 'model'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'bg-[var(--bg-canvas)]/70 text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${liveDotClass}`}
                title={agentStatusDetail ?? agentLiveStatus}
              />
              {showAgentPrefix && (
                <>
                  <span className="hidden shrink-0 tabular-nums-mono text-xs font-medium text-[var(--ink-secondary)] sm:inline">
                    {agentMeta.shortName}
                  </span>
                  <span aria-hidden="true" className="hidden text-[var(--ink-muted)] sm:inline">
                    /
                  </span>
                </>
              )}
              <span className="min-w-0 truncate text-xs font-medium text-[var(--ink-primary)]">
                {modelDisplayLabel}
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                  openMenu === 'model' ? 'rotate-180' : ''
                }`}
              />
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                if (availableEfforts.length > 0) {
                  setOpenMenu((prev) => (prev === 'thinking' ? null : 'thinking'));
                } else {
                  onToggleThinking();
                }
              }}
              aria-pressed={activeThinkingEnabled}
              aria-expanded={availableEfforts.length > 0 ? openMenu === 'thinking' : undefined}
              aria-label={t.thinkingModeTitle}
              title={
                activeThinkingEnabled
                  ? t.thinkingToggleTooltipOn
                  : t.thinkingToggleTooltipOff
              }
              className={`ui-press inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                activeThinkingEnabled
                  ? openMenu === 'thinking'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'bg-[var(--bg-canvas)]/70 text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Brain className="h-3.5 w-3.5 shrink-0" />
              <span>
                {!activeThinkingEnabled
                  ? t.thinkingOffShort
                  : effectiveEffortObj
                    ? effectiveEffortObj.name
                    : t.thinkingToggleLabel}
              </span>
              {availableEfforts.length > 0 && (
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                    openMenu === 'thinking' ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>
          </div>

          {/* Right: Quick Visualize + Terminal Sync + Primary Cobalt Send Button */}
          <div className="flex shrink-0 items-center gap-1.5">
            {onQuickVisualize && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setOpenMenu(null);
                  if (!draftInput.trim() && !hasMessages) {
                    onDraftInputChange(t.visualComposerEmptyDraft);
                    textareaRef.current?.focus();
                  } else {
                    onQuickVisualize();
                  }
                }}
                aria-label={t.visualComposerTooltip}
                title={t.visualComposerTooltip}
                className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-ink)] disabled:opacity-40"
              >
                <GitBranch className="h-4 w-4 shrink-0" />
              </button>
            )}
            <button
              type="button"
              onClick={onToggleAutoAttachTerminal}
              aria-pressed={autoAttachTerminal}
              aria-label={t.labSyncShort}
              title={autoAttachTerminal ? t.labSyncTooltipOn : t.labSyncTooltipOff}
              className={`ui-press inline-flex h-8 items-center justify-center gap-1.5 rounded-full px-2.5 text-xs font-medium ${
                autoAttachTerminal
                  ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok-ink)]'
                  : 'text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5 shrink-0" />
              {autoAttachTerminal && (
                <span className="tabular-nums-mono text-xs">
                  {terminalLineCount > 0 ? `${terminalLineCount}` : 'ON'}
                </span>
              )}
            </button>

            {isBusy ? (
              <button
                type="button"
                onClick={onCancelTurn}
                title={t.stop}
                aria-label={t.stop}
                className="ui-press flex h-8 w-8 items-center justify-center rounded-full bg-[var(--status-err-bg)] text-[var(--status-err-ink)] hover:brightness-110"
              >
                <Square className="h-3 w-3 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!draftInput.trim()}
                onClick={() => {
                  setOpenMenu(null);
                  onSendMessage(draftInput);
                }}
                title={t.send}
                aria-label={t.send}
                className="ui-press flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
