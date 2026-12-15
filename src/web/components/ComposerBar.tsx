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

interface AgentThemeTokens {
  shortName: string;
  shell: string;
  dot: string;
  agentBadge: string;
  activeTab: string;
  activeChip: string;
  activeRow: string;
  switchOn: string;
  sendBtn: string;
}

const AGENT_THEMES: Record<AgentId, AgentThemeTokens> = {
  antigravity: {
    shortName: 'agy',
    shell:
      'border-sky-500/35 bg-zinc-900/80 shadow-[0_0_0_1px_rgba(14,165,233,0.08)] focus-within:border-sky-400/75 focus-within:ring-2 focus-within:ring-sky-500/15',
    dot: 'bg-sky-400',
    agentBadge: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    activeTab: 'bg-sky-500/18 text-sky-200 border-sky-500/40',
    activeChip: 'bg-sky-500/15 text-sky-200 border-sky-500/40',
    activeRow: 'bg-sky-500/12 text-sky-100',
    switchOn: 'bg-sky-500',
    sendBtn: 'bg-sky-500 text-zinc-950 hover:bg-sky-400',
  },
  opencode: {
    shortName: 'opencode',
    shell:
      'border-emerald-500/35 bg-zinc-900/80 shadow-[0_0_0_1px_rgba(16,185,129,0.08)] focus-within:border-emerald-400/75 focus-within:ring-2 focus-within:ring-emerald-500/15',
    dot: 'bg-emerald-400',
    agentBadge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    activeTab: 'bg-emerald-500/18 text-emerald-200 border-emerald-500/40',
    activeChip: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40',
    activeRow: 'bg-emerald-500/12 text-emerald-100',
    switchOn: 'bg-emerald-500',
    sendBtn: 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400',
  },
  codex: {
    shortName: 'codex',
    shell:
      'border-violet-500/35 bg-zinc-900/80 shadow-[0_0_0_1px_rgba(139,92,246,0.09)] focus-within:border-violet-400/75 focus-within:ring-2 focus-within:ring-violet-500/15',
    dot: 'bg-violet-400',
    agentBadge: 'bg-violet-500/18 text-violet-200 border-violet-500/35',
    activeTab: 'bg-violet-500/20 text-violet-200 border-violet-500/45',
    activeChip: 'bg-violet-500/18 text-violet-200 border-violet-500/45',
    activeRow: 'bg-violet-500/15 text-violet-100',
    switchOn: 'bg-violet-500',
    sendBtn: 'bg-violet-500 text-white hover:bg-violet-400',
  },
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
  onSendMessage,
  onCancelTurn,
}: ComposerBarProps) {
  const t = MESSAGES[locale];
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [openMenu, setOpenMenu] = useState<'model' | 'thinking' | null>(null);
  const [selectedProviderTab, setSelectedProviderTab] = useState<string | null>(null);
  const [modelQuery, setModelQuery] = useState('');

  const theme = AGENT_THEMES[activeAgentId];
  const currentAgent = agents.find((a) => a.id === activeAgentId);

  // Group models by Provider (3-tier: Agent -> Provider -> Model)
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

  // Sync provider tab whenever the active model or agent changes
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
      ? `bg-amber-400 ${reducedMotion ? '' : 'animate-pulse'}`
      : agentLiveStatus === 'unavailable' || agentLiveStatus === 'error'
        ? 'bg-red-400'
        : theme.dot;

  return (
    <div ref={rootRef} className="relative">
      {/* Popover 1: 3-Tier Agent -> Provider -> Model Selector */}
      {openMenu === 'model' && (
        <div
          role="dialog"
          aria-label="Model selector"
          className="absolute bottom-full left-0 z-40 mb-2 w-[360px] max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-800 bg-zinc-950/98 p-3 shadow-2xl shadow-black/60 backdrop-blur-md"
        >
          {/* Tier 1: Agent Tabs */}
          <div className="grid grid-cols-3 gap-1 rounded-xl border border-zinc-800/90 bg-zinc-900/70 p-1">
            {agents.map((ag) => {
              const agTheme = AGENT_THEMES[ag.id];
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
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                    isSelected
                      ? agTheme.activeTab
                      : 'border-transparent text-zinc-400 hover:bg-zinc-800/60 hover:text-zinc-200'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      ag.installed ? agTheme.dot : 'bg-zinc-600'
                    }`}
                  />
                  <span className="truncate">{agTheme.shortName}</span>
                </button>
              );
            })}
          </div>

          {currentAgent && !currentAgent.installed ? (
            <div className="mt-2.5 rounded-xl border border-amber-500/25 bg-amber-950/20 px-3 py-2 text-[11px] text-amber-200">
              <strong>{currentAgent.name}</strong> {t.notInstalledBanner}
            </div>
          ) : probingModels && availableModels.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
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
                        className={`rounded-lg border px-2 py-0.5 text-[11px] font-medium transition ${
                          active
                            ? theme.activeChip
                            : 'border-zinc-800/80 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {pg.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Search input when there are many models (e.g. OpenCode) */}
              {availableModels.length > 8 && (
                <div className="relative mt-2">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    type="text"
                    value={modelQuery}
                    onChange={(e) => setModelQuery(e.target.value)}
                    placeholder={t.modelSearchPlaceholder}
                    className="w-full rounded-lg border border-zinc-800 bg-zinc-900/80 py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-600"
                  />
                </div>
              )}

              {/* Tier 3: Model List */}
              <div className="mt-2 max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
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
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                        selected
                          ? theme.activeRow
                          : 'text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {m.displayName || m.name}
                        </div>
                        {modelQuery.trim() && (
                          <div className="truncate text-[10px] text-zinc-500">
                            {m.providerName}
                          </div>
                        )}
                      </div>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 opacity-90" />}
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
          className="absolute bottom-full left-0 z-40 mb-2 w-[300px] max-w-[calc(100vw-2rem)] rounded-2xl border border-zinc-800 bg-zinc-950/98 p-3.5 shadow-2xl shadow-black/60 backdrop-blur-md sm:left-24"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <Brain className="h-3.5 w-3.5 opacity-80" />
                <span>{t.thinkingModeTitle}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500">
                {t.thinkingModeDesc}
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={activeThinkingEnabled}
              disabled={isBusy}
              onClick={onToggleThinking}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                activeThinkingEnabled ? theme.switchOn : 'bg-zinc-700'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                  activeThinkingEnabled ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {availableEfforts.length > 0 && (
            <div
              className={`mt-3 border-t border-zinc-800/80 pt-3 transition-opacity ${
                activeThinkingEnabled ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <div className="mb-1.5 text-[11px] font-medium text-zinc-400">
                {t.effortSectionTitle}
              </div>
              <div className="flex flex-wrap gap-1">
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
                      className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                        selected
                          ? theme.activeChip
                          : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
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

      {/* Main Composer Card */}
      <div
        data-agent-theme={activeAgentId}
        className={`flex flex-col rounded-2xl border transition-all duration-200 ${theme.shell}`}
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
          className="w-full resize-none bg-transparent px-4 pt-3.5 pb-2 text-sm leading-relaxed text-zinc-100 placeholder-zinc-500 outline-none"
        />

        {/* Minimal, Balanced Single-Line Footer */}
        <div className="flex items-center justify-between gap-2 px-3 pb-2.5">
          {/* Left: Clean Model Pill + Clean Reasoning Pill */}
          <div className="flex min-w-0 items-center gap-1.5">
            {/* Unified Agent & Model Pill */}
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
              className={`inline-flex min-w-0 max-w-[260px] items-center gap-1.5 rounded-xl border px-2 py-1 text-xs transition hover:brightness-110 disabled:opacity-50 ${
                openMenu === 'model'
                  ? theme.activeTab
                  : 'border-zinc-800/90 bg-zinc-950/60 text-zinc-200 hover:border-zinc-700'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${liveDotClass}`}
                title={agentStatusDetail ?? agentLiveStatus}
              />
              <span
                className={`shrink-0 rounded-md border px-1.5 py-0.2 font-mono text-[10px] font-medium leading-4 ${theme.agentBadge}`}
              >
                {theme.shortName}
              </span>
              <span className="min-w-0 truncate text-[11px] font-medium text-zinc-200">
                {probingModels && !selectedModel
                  ? t.probingModels
                  : selectedModel?.displayName || selectedModel?.name || currentAgent?.name}
              </span>
              <ChevronDown
                className={`h-3 w-3 shrink-0 text-zinc-500 transition-transform ${
                  openMenu === 'model' ? 'rotate-180' : ''
                }`}
              />
            </button>

            {/* Unified Thinking & Effort Pill */}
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
              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-xl border px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                activeThinkingEnabled
                  ? openMenu === 'thinking'
                    ? theme.activeTab
                    : 'border-zinc-800/90 bg-zinc-950/60 text-zinc-200 hover:border-zinc-700'
                  : 'border-transparent bg-transparent text-zinc-500 hover:bg-zinc-800/60 hover:text-zinc-300'
              }`}
            >
              <Brain className="h-3 w-3 shrink-0" />
              <span>
                {!activeThinkingEnabled
                  ? t.thinkingOffShort
                  : effectiveEffortObj
                    ? effectiveEffortObj.name
                    : t.thinkingToggleLabel}
              </span>
              {availableEfforts.length > 0 && (
                <ChevronDown
                  className={`h-3 w-3 shrink-0 text-zinc-500 transition-transform ${
                    openMenu === 'thinking' ? 'rotate-180' : ''
                  }`}
                />
              )}
            </button>
          </div>

          {/* Right: Subtle Terminal Sync Icon + Circular Send / Stop Button */}
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleAutoAttachTerminal}
              aria-pressed={autoAttachTerminal}
              aria-label={t.labSyncShort}
              title={autoAttachTerminal ? t.labSyncTooltipOn : t.labSyncTooltipOff}
              className={`inline-flex h-8 items-center justify-center gap-1 rounded-full border px-2.5 text-[11px] transition ${
                autoAttachTerminal
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-transparent text-zinc-500 hover:bg-zinc-800/70 hover:text-zinc-200'
              }`}
            >
              <Terminal className="h-3.5 w-3.5 shrink-0" />
              {autoAttachTerminal && (
                <span className="font-mono text-[10px]">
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
                className="flex h-8 w-8 items-center justify-center rounded-full border border-red-500/40 bg-red-500/15 text-red-200 transition hover:bg-red-500/25"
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
                className={`flex h-8 w-8 items-center justify-center rounded-full transition disabled:cursor-not-allowed disabled:opacity-30 ${theme.sendBtn}`}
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
