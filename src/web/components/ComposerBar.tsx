import type { TutorSelection } from '../../shared/types.js';
import { tutors } from '../../shared/tutors/registry.js';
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
  GraduationCap,
  Keyboard,
  Loader2,
  RefreshCw,
  Mic,
  Search,
  Settings2,
  Square,
  Terminal,
  X,
} from 'lucide-react';
import type {
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  AgentStatusState,
  Locale,
  VoiceCloudProvider,
  VoiceStatusResponse,
} from '../../shared/types.js';
import { api } from '../api.js';
import { MESSAGES } from '../i18n.js';
import { showToast } from './ToastHost.js';
import {
  formatRecordingDuration,
  useVoiceInput,
} from '../utils/voiceInput.js';

const AGENT_META: Record<AgentId, { shortName: string; dot: string }> = {
  antigravity: { shortName: 'agy', dot: 'bg-sky-400' },
  opencode: { shortName: 'opencode', dot: 'bg-[var(--status-ok)]' },
  codex: { shortName: 'codex', dot: 'bg-violet-400' },
};

interface ComposerBarProps {
  locale: Locale;
  hasMessages: boolean;
  selectedTutor?: TutorSelection;
  onChooseTutor?: (id: TutorSelection) => void;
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
  onRefreshModels: () => void;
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
  isTouchMobile: boolean;
  isMobileKeyboardOpen: boolean;
  voiceStatus?: VoiceStatusResponse | null;
  onVoiceStatusChange?: (status: VoiceStatusResponse) => void;
}

const VOICE_PROVIDER_DEFAULTS: Record<VoiceCloudProvider, { model: string; apiUrl: string }> = {
  siliconflow: {
    model: 'FunAudioLLM/SenseVoiceSmall',
    apiUrl: 'https://api.siliconflow.cn/v1/audio/transcriptions',
  },
  groq: {
    model: 'whisper-large-v3-turbo',
    apiUrl: 'https://api.groq.com/openai/v1/audio/transcriptions',
  },
  custom: {
    model: 'whisper-large-v3-turbo',
    apiUrl: '',
  },
};

export function ComposerBar({
  locale,
  hasMessages,
  selectedTutor = 'auto',
  onChooseTutor,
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
  onRefreshModels,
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
  isTouchMobile,
  isMobileKeyboardOpen,
  voiceStatus,
  onVoiceStatusChange,
}: ComposerBarProps) {
  const t = MESSAGES[locale];
  const rootRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [openMenu, setOpenMenu] = useState<'tutor' | 'model' | 'thinking' | 'voice' | null>(null);
  const [selectedProviderTab, setSelectedProviderTab] = useState<string | null>(null);
  const [modelQuery, setModelQuery] = useState('');
  const [voiceProviderDraft, setVoiceProviderDraft] = useState<VoiceCloudProvider>(
    () => voiceStatus?.provider ?? 'siliconflow',
  );
  const [voiceApiKeyDraft, setVoiceApiKeyDraft] = useState('');
  const [voiceModelDraft, setVoiceModelDraft] = useState(
    () => voiceStatus?.model ?? VOICE_PROVIDER_DEFAULTS.siliconflow.model,
  );
  const [voiceApiUrlDraft, setVoiceApiUrlDraft] = useState(
    () => voiceStatus?.apiUrl ?? '',
  );
  const [savingVoiceConfig, setSavingVoiceConfig] = useState(false);
  const [voiceConfigError, setVoiceConfigError] = useState<string | null>(null);
  const [inputMode, setInputMode] = useState<'voice' | 'text'>(() =>
    isTouchMobile ? 'voice' : 'text',
  );
  const userToggledInputModeRef = useRef(false);

  useEffect(() => {
    if (!isTouchMobile) {
      userToggledInputModeRef.current = false;
      setInputMode('text');
    } else if (!userToggledInputModeRef.current) {
      setInputMode('voice');
    }
  }, [isTouchMobile]);

  const isVoiceMode = isTouchMobile && inputMode === 'voice';

  const voice = useVoiceInput({
    locale,
    isMobile: isTouchMobile,
    cloudStatus: voiceStatus,
    existingDraft: draftInput,
    onDraftReady: (text) => {
      onDraftInputChange(text);
    },
    onSendReady: (text) => {
      if (!isBusy && text.trim()) {
        setOpenMenu(null);
        onSendMessage(text.trim());
      } else {
        onDraftInputChange(text);
      }
    },
  });

  const openVoiceConfigMenu = () => {
    const provider = voiceStatus?.provider ?? 'siliconflow';
    setVoiceProviderDraft(provider);
    setVoiceModelDraft(voiceStatus?.model ?? VOICE_PROVIDER_DEFAULTS[provider].model);
    setVoiceApiUrlDraft(voiceStatus?.apiUrl ?? VOICE_PROVIDER_DEFAULTS[provider].apiUrl);
    setVoiceApiKeyDraft('');
    setVoiceConfigError(null);
    setOpenMenu('voice');
  };

  const handleSaveVoiceConfig = async () => {
    const key = voiceApiKeyDraft.trim();
    if (!key) {
      setVoiceConfigError(
        locale === 'zh' ? '请先粘贴 API Key' : 'Please paste an API key first',
      );
      return;
    }
    if (voiceProviderDraft === 'custom' && !voiceApiUrlDraft.trim()) {
      setVoiceConfigError(
        locale === 'zh' ? '请填写接口地址' : 'Please provide an endpoint URL',
      );
      return;
    }
    setSavingVoiceConfig(true);
    setVoiceConfigError(null);
    try {
      const updated = await api.saveVoiceConfig({
        provider: voiceProviderDraft,
        apiKey: key,
        model: voiceModelDraft.trim() || null,
        apiUrl: voiceProviderDraft === 'custom' ? voiceApiUrlDraft.trim() : null,
      });
      onVoiceStatusChange?.(updated);
      voice.clearError();
      setVoiceApiKeyDraft('');
      setOpenMenu(null);
      showToast(t.voiceSavedToast, 'success');
    } catch (err) {
      setVoiceConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingVoiceConfig(false);
    }
  };

  const handleClearVoiceConfig = async () => {
    setSavingVoiceConfig(true);
    setVoiceConfigError(null);
    try {
      const updated = await api.clearVoiceConfig();
      onVoiceStatusChange?.(updated);
      voice.clearError();
      setOpenMenu(null);
      showToast(t.voiceClearedToast, 'info');
    } catch (err) {
      setVoiceConfigError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingVoiceConfig(false);
    }
  };

  const switchToKeyboard = (focusInput = false) => {
    userToggledInputModeRef.current = true;
    if (voice.state === 'listening') {
      voice.stopToDraft();
    }
    voice.clearError();
    setOpenMenu(null);
    setInputMode('text');
    if (focusInput && typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus();
      });
    }
  };

  const switchToVoice = () => {
    userToggledInputModeRef.current = true;
    setOpenMenu(null);
    if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setInputMode('voice');
  };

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
  const fastOpenCode = activeAgentId === 'opencode' && availableEfforts.some(e => e.id === 'low');
  const hasEffort = (id?: string | null) => availableEfforts.some(e => e.id === id);
  const preferredEffort = [
    activeReasoningEffort, fastOpenCode ? 'low' : null, currentAgent?.defaultEffort, 'default',
  ].find(id => id && hasEffort(id)) ?? availableEfforts[0]?.id;
  const effectiveEffortId = !activeThinkingEnabled && hasNoneEffort
    ? 'none'
    : !activeThinkingEnabled && fastOpenCode ? 'low' : preferredEffort;
  const effectiveEffortObj = availableEfforts.find((e) => e.id === effectiveEffortId);

  useEffect(() => {
    setSelectedProviderTab(selectedModel?.providerId ?? null);
    setModelQuery('');
  }, [activeAgentId, selectedModel?.providerId]);

  // Auto-grow textarea smoothly (compact bounds when mobile keyboard is open)
  useEffect(() => {
    if (isVoiceMode) return;
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const minH = isMobileKeyboardOpen ? 36 : 44;
    const maxH = isMobileKeyboardOpen ? 108 : 168;
    const next = Math.min(maxH, Math.max(minH, el.scrollHeight));
    el.style.height = `${next}px`;
  }, [draftInput, isMobileKeyboardOpen, isVoiceMode]);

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
    // Never submit while an IME (e.g. Chinese Pinyin) is composing
    if (e.nativeEvent.isComposing || e.keyCode === 229) {
      return;
    }

    if (isTouchMobile) {
      // On mobile/touch devices, Enter inserts a newline; send via button
      // (still allow Cmd/Ctrl+Enter when an external keyboard is attached)
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (!isBusy && draftInput.trim()) {
          setOpenMenu(null);
          onSendMessage(draftInput);
        }
      }
      return;
    }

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

  const zh = locale === 'zh';
  const tutorLabel = zh ? '选择导师' : 'Select tutor';
  const tutorOptions = [
    { id: 'auto', label: zh ? '自动选择' : 'Auto', hint: zh ? '根据学习目标匹配导师' : 'Match your learning goal' },
    { id: 'socrates', label: tutors.socrates[locale], hint: zh ? '用问题引导我思考' : 'Guide me with questions' },
    { id: 'feynman', label: tutors.feynman[locale], hint: zh ? '用类比帮我理解，再让我复述' : 'Explain, then let me teach it back' },
  ] as const;
  const tutorName = selectedTutor === 'auto' ? tutorOptions[0].label : tutors[selectedTutor][locale];

  return (
    <div ref={rootRef} className="relative">
      {openMenu === 'tutor' && (
        <div role="group" aria-label={tutorLabel}
          className="ui-popover-up absolute bottom-full left-0 z-40 mb-2 w-64 max-w-full rounded-2xl bg-[var(--bg-elevated)] p-1.5 shadow-2xl ring-1 ring-[var(--hairline-strong)]">
          {tutorOptions.map(({ id, label, hint }) => {
            if (hasMessages && id === 'auto') return null;
            const active = selectedTutor === id;
            return (
              <button key={id} type="button" aria-pressed={active} disabled={isBusy}
                onClick={() => {
                  setOpenMenu(null);
                  if (!active) onChooseTutor?.(id);
                }}
                className={`ui-press flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm ${active
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]'}`}>
                <span className="font-medium">{label}
                  <span className="block text-xs font-normal text-[var(--ink-muted)]">{hint}</span>
                </span>
                {active && <Check className="h-4 w-4" />}
              </button>
            );
          })}
        </div>
      )}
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

          {currentAgent && (
            <div className="mt-2 flex items-center justify-between px-1 text-xs text-[var(--ink-secondary)]">
              <span>{locale === 'zh' ? `${availableModels.length} 个模型` : `${availableModels.length} models`}</span>
              <button
                type="button"
                disabled={probingModels || !currentAgent.installed}
                onClick={() => {
                  setModelQuery('');
                  onRefreshModels();
                }}
                className="ui-press inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 hover:bg-[var(--bg-surface)] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${probingModels ? 'animate-spin' : ''}`} />
                {probingModels ? t.probingModels : locale === 'zh' ? '刷新模型' : 'Refresh models'}
              </button>
            </div>
          )}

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
                {fastOpenCode && !hasNoneEffort
                  ? (zh ? '关闭后使用低推理档位并隐藏思考记录，此模型不支持完全关闭推理。' : 'Off uses low effort and hides the trace. This model cannot disable reasoning.')
                  : t.thinkingModeDesc}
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

      {/* Popover 3: Free Cloud Voice STT Configuration */}
      {openMenu === 'voice' && (
        <div
          role="dialog"
          aria-label={t.voiceConfigTitle}
          className="ui-popover-up absolute right-0 bottom-full left-0 z-40 mb-2 rounded-2xl bg-[var(--bg-elevated)] p-3.5 shadow-2xl ring-1 ring-[var(--hairline-strong)] sm:left-auto sm:w-[380px]"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
                <Mic className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
                <span>{t.voiceConfigTitle}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {t.voiceConfigDesc}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setOpenMenu(null)}
              aria-label={t.cancel}
              className="ui-press shrink-0 rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-[var(--bg-surface)] p-1">
            {(
              [
                ['siliconflow', t.voiceProviderSiliconFlow],
                ['groq', t.voiceProviderGroq],
                ['custom', t.voiceProviderCustom],
              ] as Array<[VoiceCloudProvider, string]>
            ).map(([pid, label]) => {
              const selected = voiceProviderDraft === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => {
                    setVoiceProviderDraft(pid);
                    setVoiceModelDraft(VOICE_PROVIDER_DEFAULTS[pid].model);
                    setVoiceApiUrlDraft(VOICE_PROVIDER_DEFAULTS[pid].apiUrl);
                    setVoiceConfigError(null);
                  }}
                  className={`ui-press truncate rounded-lg px-2 py-1.5 text-[11px] font-medium ${
                    selected
                      ? 'bg-[var(--bg-canvas)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 space-y-2.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                {t.voiceApiKeyLabel}
              </label>
              <input
                type="password"
                autoComplete="off"
                value={voiceApiKeyDraft}
                onChange={(e) => setVoiceApiKeyDraft(e.target.value)}
                placeholder={
                  voiceProviderDraft === 'siliconflow'
                    ? t.voiceApiKeyPlaceholderSf
                    : voiceProviderDraft === 'groq'
                      ? t.voiceApiKeyPlaceholderGroq
                      : t.voiceApiKeyPlaceholderCustom
                }
                className="w-full rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] focus:ring-[var(--accent-ring)]"
              />
            </div>

            {voiceProviderDraft === 'custom' && (
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                  {t.voiceApiUrlLabel}
                </label>
                <input
                  type="url"
                  value={voiceApiUrlDraft}
                  onChange={(e) => setVoiceApiUrlDraft(e.target.value)}
                  placeholder="https://api.groq.com/openai/v1/audio/transcriptions"
                  className="w-full rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] focus:ring-[var(--accent-ring)]"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                {t.voiceModelLabel}
              </label>
              <input
                type="text"
                value={voiceModelDraft}
                onChange={(e) => setVoiceModelDraft(e.target.value)}
                placeholder={VOICE_PROVIDER_DEFAULTS[voiceProviderDraft].model}
                className="w-full rounded-xl bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] focus:ring-[var(--accent-ring)]"
              />
            </div>

            {voiceConfigError && (
              <div className="rounded-lg bg-[var(--status-err-bg)] px-2.5 py-1.5 text-xs text-[var(--status-err-ink)]">
                {voiceConfigError}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-1">
              {voiceStatus?.source === 'ui' ? (
                <button
                  type="button"
                  disabled={savingVoiceConfig}
                  onClick={() => void handleClearVoiceConfig()}
                  className="ui-press rounded-lg px-2 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-50"
                >
                  {t.voiceClearBtn}
                </button>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={savingVoiceConfig}
                  onClick={() => setOpenMenu(null)}
                  className="ui-press rounded-lg bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)]"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  disabled={savingVoiceConfig}
                  onClick={() => void handleSaveVoiceConfig()}
                  className="ui-press rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
                >
                  {savingVoiceConfig ? t.voiceSavingBtn : t.voiceSaveBtn}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Unified Composer Surface (Neutral Graphite/Paper + Cobalt Focus Ring) */}
      <div
        data-agent-theme={activeAgentId}
        data-input-mode={isVoiceMode ? 'voice' : 'text'}
        className={`flex flex-col bg-[var(--bg-surface)] ring-1 ring-transparent transition-[box-shadow,background-color] duration-200 focus-within:ring-[var(--accent-ring)] ${
          isMobileKeyboardOpen ? 'rounded-xl' : 'rounded-2xl'
        }`}
      >
        {isVoiceMode ? (
          <div className="px-3 pt-2.5 pb-2">
            {voice.error && (
              <div className="mb-2 flex items-start justify-between gap-2 rounded-xl bg-[var(--status-warn-bg)] px-3 py-2 text-xs leading-relaxed text-[var(--status-warn-ink)]">
                <div className="min-w-0 flex-1 space-y-2">
                  <div>{voice.error}</div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {voice.suggestCloudSetup && (
                      <button
                        type="button"
                        onClick={openVoiceConfigMenu}
                        className="ui-press inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
                      >
                        <Settings2 className="h-3 w-3" />
                        <span>{t.voiceConfigBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => switchToKeyboard(true)}
                      className="ui-press inline-flex items-center gap-1 rounded-lg bg-[var(--bg-canvas)]/80 px-2 py-1 text-xs font-medium text-[var(--ink-primary)]"
                    >
                      <Keyboard className="h-3 w-3" />
                      <span>{t.voiceSwitchToKeyboard}</span>
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={voice.clearError}
                  aria-label={t.cancel}
                  className="ui-press shrink-0 rounded-md p-1 hover:bg-black/10"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {voice.state === 'listening' ? (
              <div className="space-y-2.5 rounded-xl bg-[var(--bg-canvas)]/85 p-3 ring-1 ring-[var(--accent-ring)]">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-medium text-[var(--accent-ink)]">
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 rounded-full bg-[var(--status-err)] ${
                        reducedMotion ? '' : 'animate-pulse'
                      }`}
                    />
                    <span className="tabular-nums-mono">
                      {formatRecordingDuration(voice.elapsedSec)}
                    </span>
                  </div>
                  <span className="truncate text-[11px] text-[var(--ink-muted)]">
                    {voice.engine === 'cloud' && voiceStatus?.providerLabel
                      ? voiceStatus.providerLabel
                      : t.voiceCloudBrowserBadge}
                  </span>
                </div>

                <div className="max-h-24 overflow-y-auto text-[14.5px] leading-relaxed text-[var(--ink-primary)]">
                  {voice.liveTranscript ? (
                    <span>{voice.liveTranscript}</span>
                  ) : (
                    <span className="text-xs text-[var(--ink-muted)]">
                      {voice.engine === 'cloud'
                        ? t.voiceListeningCloud
                        : t.voiceListening}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={voice.cancel}
                    className="ui-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t.cancel}</span>
                  </button>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={voice.stopToDraft}
                      className="ui-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--bg-surface)] px-3 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
                    >
                      <span>{t.voiceToDraft}</span>
                    </button>
                    <button
                      type="button"
                      onClick={voice.stopAndSend}
                      className="ui-press inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--accent)] px-3.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
                    >
                      <ArrowUp className="h-3.5 w-3.5 stroke-[2.25]" />
                      <span>{t.voiceSendNow}</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : voice.state === 'transcribing' ? (
              <div className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[var(--bg-canvas)]/80 px-3 py-2.5 text-xs font-medium text-[var(--ink-secondary)]">
                <Loader2
                  className={`h-4 w-4 text-[var(--accent-ink)] ${
                    reducedMotion ? '' : 'animate-spin'
                  }`}
                />
                <span>{t.voiceTranscribing}</span>
              </div>
            ) : (
              <div className="space-y-2">
                {draftInput.trim() && (
                  <div className="flex items-start justify-between gap-2 rounded-xl bg-[var(--bg-canvas)]/75 px-3 py-2 text-sm leading-relaxed text-[var(--ink-primary)]">
                    <div className="max-h-24 min-w-0 flex-1 overflow-y-auto whitespace-pre-wrap break-words">
                      {draftInput}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => switchToKeyboard(true)}
                        className="ui-press rounded-lg px-2 py-1 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                      >
                        {t.voiceDraftEdit}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDraftInputChange('')}
                        aria-label={t.voiceDraftClear}
                        className="ui-press rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => switchToKeyboard(true)}
                    aria-label={t.voiceSwitchToKeyboard}
                    title={t.voiceSwitchToKeyboard}
                    className="ui-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-canvas)]/75 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
                  >
                    <Keyboard className="h-4.5 w-4.5" />
                  </button>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      setOpenMenu(null);
                      voice.start();
                    }}
                    className="ui-press flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--bg-canvas)]/90 px-3 text-sm font-medium text-[var(--ink-primary)] ring-1 ring-[var(--hairline-strong)] hover:bg-[var(--bg-surface-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Mic className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />
                    <span className="truncate">
                      {draftInput.trim() ? t.voiceTapToAppend : t.voiceTapToSpeak}
                    </span>
                    <span className="hidden shrink-0 rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent-ink)] min-[380px]:inline">
                      {voiceStatus?.cloudConfigured && voiceStatus.providerLabel
                        ? voiceStatus.providerLabel
                        : t.voiceCloudBrowserBadge}
                    </span>
                  </button>

                  {isBusy ? (
                    <button
                      type="button"
                      onClick={onCancelTurn}
                      title={t.stop}
                      aria-label={t.stop}
                      className="ui-press flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--status-err-bg)] text-[var(--status-err-ink)] hover:brightness-110"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                    </button>
                  ) : draftInput.trim() ? (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenu(null);
                        onSendMessage(draftInput);
                      }}
                      title={t.send}
                      aria-label={t.send}
                      className="ui-press flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
                    >
                      <ArrowUp className="h-4.5 w-4.5 stroke-[2.25]" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={openVoiceConfigMenu}
                      title={t.voiceConfigBtn}
                      aria-label={t.voiceConfigBtn}
                      className={`ui-press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                        voiceStatus?.cloudConfigured
                          ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                          : 'bg-[var(--bg-canvas)]/75 text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      <Settings2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            rows={1}
            enterKeyHint={isTouchMobile ? 'enter' : 'send'}
            value={draftInput}
            onChange={(e) => onDraftInputChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              hasMessages
                ? t.composerReplyPlaceholder
                : isTouchMobile
                  ? t.composerEmptyPlaceholderMobile
                  : t.composerEmptyPlaceholder
            }
            className={`w-full resize-none overflow-y-auto bg-transparent text-base leading-relaxed text-[var(--ink-primary)] outline-none lg:text-[14.5px] ${
              isMobileKeyboardOpen ? 'px-3 pt-2 pb-1' : 'px-4 pt-3.5 pb-2'
            }`}
          />
        )}

        {/* Calm Single-Line Control Bar */}
        <div
          className={`flex items-center justify-between gap-2 ${
            isMobileKeyboardOpen ? 'px-2 pb-1.5' : 'px-3 pb-2.5'
          }`}
        >
          <div className="flex min-w-0 items-center gap-1">
            {onChooseTutor && (
              <button type="button" aria-label={tutorLabel + ' · ' + tutorName}
                title={tutorLabel + ' · ' + tutorName} disabled={isBusy}
                aria-expanded={openMenu === 'tutor'}
                onClick={() => setOpenMenu(prev => prev === 'tutor' ? null : 'tutor')}
                className={`ui-press inline-flex shrink-0 items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium disabled:opacity-50 ${openMenu === 'tutor'
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'bg-[var(--bg-canvas)]/70 text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]'}`}>
                <GraduationCap className="h-4 w-4 text-[var(--ink-secondary)]" />
                <span className="hidden w-16 text-center sm:inline-block">{tutorName}</span>
                <ChevronDown className={`h-3.5 w-3.5 text-[var(--ink-muted)] transition-transform ${openMenu === 'tutor' ? 'rotate-180' : ''}`} />
              </button>
            )}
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
              <span className="hidden sm:inline">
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

          {/* Right: Quick Visualize + Terminal Sync + (Mobile Mic Toggle + Send/Stop in text mode) */}
          <div className="flex shrink-0 items-center gap-1.5">
            {isTouchMobile && !isVoiceMode && (
              <button
                type="button"
                onClick={switchToVoice}
                aria-label={t.voiceSwitchToVoice}
                title={t.voiceSwitchToVoice}
                className="ui-press inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--accent-ink)]"
              >
                <Mic className="h-4 w-4 shrink-0" />
              </button>
            )}
            {onQuickVisualize && (
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setOpenMenu(null);
                  if (!draftInput.trim() && !hasMessages) {
                    onDraftInputChange(t.visualComposerEmptyDraft);
                    if (!isVoiceMode) {
                      textareaRef.current?.focus();
                    }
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

            {!isVoiceMode &&
              (isBusy ? (
                <button
                  type="button"
                  onClick={onCancelTurn}
                  title={t.stop}
                  aria-label={t.stop}
                  className={`ui-press flex items-center justify-center rounded-full bg-[var(--status-err-bg)] text-[var(--status-err-ink)] hover:brightness-110 ${
                    isMobileKeyboardOpen ? 'h-8 w-8' : 'h-9 w-9 sm:h-8 sm:w-8'
                  }`}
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
                  className={`ui-press flex items-center justify-center rounded-full bg-[var(--accent)] text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-35 ${
                    isMobileKeyboardOpen ? 'h-8 w-8' : 'h-9 w-9 sm:h-8 sm:w-8'
                  }`}
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.25]" />
                </button>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
