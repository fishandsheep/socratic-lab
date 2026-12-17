import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  ArrowLeftRight,
  Code2,
  Expand,
  GitBranch,
  Info,
  MessageSquarePlus,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Wrench,
  X,
} from 'lucide-react';
import type { Locale } from '../../../shared/types.js';
import { parseVisualSpec, type VisualParam, type VisualSpec } from '../../../shared/visual.js';
import {
  evalVisualExpr,
  formatVisualNumber,
  interpolateVisualText,
  type ExprScope,
} from '../../../shared/visualExpr.js';
import { MESSAGES } from '../../i18n.js';
import { ChartCanvas } from './ChartCanvas.js';
import { GraphCanvas, type SelectedVisualItem } from './GraphCanvas.js';
import {
  filterVisibleSequenceMessages,
  SequenceCanvas,
} from './SequenceCanvas.js';
import { getTonePalette } from './themeTokens.js';

interface VisualDiagramCardProps {
  raw: string;
  locale: Locale;
  onAskTutor?: (prompt: string) => void;
}

const SPEED_OPTIONS = [0.7, 1, 1.5] as const;

function buildInitialParams(params: VisualParam[]): Record<string, number | boolean | string> {
  const out: Record<string, number | boolean | string> = {};
  for (const p of params) {
    out[p.id] = p.value;
  }
  return out;
}

export default function VisualDiagramCard({
  raw,
  locale,
  onAskTutor,
}: VisualDiagramCardProps) {
  const t = MESSAGES[locale];
  const parsed = useMemo(() => parseVisualSpec(raw), [raw]);

  if (!parsed.ok) {
    return (
      <div className="my-3 overflow-hidden rounded-2xl bg-[var(--status-warn-bg)]">
        <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] px-3.5 py-2.5 text-xs text-[var(--status-warn-ink)]">
          <div className="flex items-center gap-1.5 font-semibold">
            <Wrench className="h-3.5 w-3.5" />
            <span>{t.visualParseError}</span>
          </div>
          {onAskTutor && (
            <button
              type="button"
              onClick={() =>
                onAskTutor(
                  locale === 'zh'
                    ? `上一条回复中的 \`\`\`visual 交互图 JSON 解析失败（${parsed.error}），请重新输出一个合法、紧凑的 \`\`\`visual 交互图。`
                    : `The \`\`\`visual diagram JSON in your previous reply failed to parse (${parsed.error}). Please output a clean, valid, compact \`\`\`visual block.`,
                )
              }
              className="ui-press rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
            >
              {t.visualAskFix}
            </button>
          )}
        </div>
        <div className="px-3.5 py-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {parsed.error}
        </div>
        <details className="border-t border-[var(--hairline)] px-3.5 py-2 text-xs text-[var(--ink-muted)]">
          <summary className="cursor-pointer select-none hover:text-[var(--ink-primary)]">
            {t.visualRawJson}
          </summary>
          <pre className="mt-2 max-h-40 overflow-auto rounded-lg bg-[var(--bg-code)] p-2.5 font-mono text-xs text-[var(--ink-secondary)]">
            {raw}
          </pre>
        </details>
      </div>
    );
  }

  return (
    <VisualDiagramRuntime
      spec={parsed.spec}
      raw={raw}
      locale={locale}
      onAskTutor={onAskTutor}
    />
  );
}

function VisualDiagramRuntime({
  spec,
  raw,
  locale,
  onAskTutor,
}: {
  spec: VisualSpec;
  raw: string;
  locale: Locale;
  onAskTutor?: (prompt: string) => void;
}) {
  const t = MESSAGES[locale];

  const [paramValues, setParamValues] = useState<Record<string, number | boolean | string>>(
    () => buildInitialParams(spec.params),
  );
  const [dragOffsets, setDragOffsets] = useState<
    Record<string, { dx: number; dy: number }>
  >({});
  const [selected, setSelected] = useState<SelectedVisualItem | null>(null);
  const [showRaw, setShowRaw] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [speedIdx, setSpeedIdx] = useState<number>(1);
  const [xProbe, setXProbe] = useState<number | null>(() =>
    spec.kind === 'chart' && spec.x
      ? spec.x.min + (spec.x.max - spec.x.min) * 0.5
      : null,
  );

  // Initial step: for sequence start at step 0 (playable right away); for graph/chart start at step 0 if steps exist, else -1
  const initialStep =
    spec.kind === 'sequence'
      ? 0
      : spec.steps.length > 0
        ? 0
        : -1;
  const [activeStepIndex, setActiveStepIndex] = useState<number>(initialStep);

  // Reset internal state cleanly if the underlying spec identity changes
  useEffect(() => {
    setParamValues(buildInitialParams(spec.params));
    setDragOffsets({});
    setSelected(null);
    setPlaying(false);
    setActiveStepIndex(
      spec.kind === 'sequence' ? 0 : spec.steps.length > 0 ? 0 : -1,
    );
    setXProbe(
      spec.kind === 'chart' && spec.x
        ? spec.x.min + (spec.x.max - spec.x.min) * 0.5
        : null,
    );
  }, [spec]);

  // Close fullscreen modal on Escape
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  const scope: ExprScope = useMemo(
    () => ({
      ...paramValues,
      step: Math.max(0, activeStepIndex),
      ...(xProbe !== null ? { x: xProbe } : {}),
    }),
    [paramValues, activeStepIndex, xProbe],
  );

  const visibleSequenceMessages = useMemo(
    () =>
      spec.kind === 'sequence' ? filterVisibleSequenceMessages(spec, scope) : [],
    [spec, scope],
  );

  const totalSteps =
    spec.kind === 'sequence'
      ? visibleSequenceMessages.length
      : spec.steps.length;

  // Clamp activeStepIndex if dynamic `when` toggles shorten the message list
  useEffect(() => {
    if (totalSteps === 0) {
      if (activeStepIndex !== -1) setActiveStepIndex(-1);
    } else if (activeStepIndex >= totalSteps) {
      setActiveStepIndex(totalSteps - 1);
    }
  }, [totalSteps, activeStepIndex]);

  // Apply chart preset step params when stepping through a chart
  useEffect(() => {
    if (spec.kind !== 'chart') return;
    if (activeStepIndex < 0 || activeStepIndex >= spec.steps.length) return;
    const st = spec.steps[activeStepIndex];
    if (st.set) {
      setParamValues((prev) => ({ ...prev, ...st.set }));
    }
    if (st.xProbe !== undefined) {
      setXProbe(st.xProbe);
    }
  }, [spec, activeStepIndex]);

  // Playback timer
  const speed = SPEED_OPTIONS[speedIdx];
  useEffect(() => {
    if (!playing || totalSteps <= 1) return;
    const intervalMs = Math.round(1800 / speed);
    const id = window.setInterval(() => {
      setActiveStepIndex((prev) => {
        if (prev < 0) return 0;
        if (prev >= totalSteps - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, totalSteps, speed]);

  // Live computed metrics
  const computedMetrics = useMemo(() => {
    return spec.metrics.map((m) => {
      const val = evalVisualExpr(m.expr, scope);
      const formatted =
        val === null
          ? '—'
          : typeof val === 'number'
            ? formatVisualNumber(val, m.fmt)
            : typeof val === 'boolean'
              ? val
                ? 'ON'
                : 'OFF'
              : val;
      return {
        ...m,
        displayValue: `${formatted}${m.unit ? ` ${m.unit}` : ''}`,
      };
    });
  }, [spec.metrics, scope]);

  const currentStepBanner = useMemo(() => {
    if (activeStepIndex < 0 || totalSteps === 0) return null;
    if (spec.kind === 'sequence') {
      const msg = visibleSequenceMessages[activeStepIndex];
      if (!msg) return null;
      return {
        title: interpolateVisualText(msg.label, scope),
        explain: msg.detail ? interpolateVisualText(msg.detail, scope) : '',
      };
    }
    const st = spec.steps[activeStepIndex];
    if (!st) return null;
    return {
      title: interpolateVisualText(st.title, scope),
      explain: interpolateVisualText(st.explain, scope),
    };
  }, [spec, activeStepIndex, totalSteps, visibleSequenceMessages, scope]);

  const isDirty = useMemo(() => {
    if (Object.keys(dragOffsets).length > 0) return true;
    return spec.params.some((p) => paramValues[p.id] !== p.value);
  }, [dragOffsets, paramValues, spec.params]);

  function handleReset() {
    setParamValues(buildInitialParams(spec.params));
    setDragOffsets({});
    setSelected(null);
    setPlaying(false);
    setActiveStepIndex(initialStep);
  }

  function handleTogglePlay() {
    if (totalSteps <= 1) return;
    if (playing) {
      setPlaying(false);
    } else {
      if (activeStepIndex < 0 || activeStepIndex >= totalSteps - 1) {
        setActiveStepIndex(0);
      }
      setPlaying(true);
    }
  }

  function handleAskTutorAboutState() {
    if (!onAskTutor) return;
    const paramSummaryParts = spec.params.map((p) => {
      const cur = paramValues[p.id];
      const valText =
        typeof cur === 'boolean'
          ? cur
            ? locale === 'zh'
              ? '开启'
              : 'ON'
            : locale === 'zh'
              ? '关闭'
              : 'OFF'
          : `${cur}${p.unit ? p.unit : ''}`;
      return `${p.label}=${valText}`;
    });
    const paramSuffix =
      paramSummaryParts.length > 0
        ? locale === 'zh'
          ? `（当前参数：${paramSummaryParts.join('，')}）`
          : ` (current params: ${paramSummaryParts.join(', ')})`
        : '';

    let focusText: string;
    if (selected) {
      focusText =
        locale === 'zh'
          ? `「${selected.label}」${selected.value ? `（${selected.value}）` : ''}`
          : `"${selected.label}"${selected.value ? ` (${selected.value})` : ''}`;
    } else if (currentStepBanner) {
      focusText =
        locale === 'zh'
          ? `第 ${activeStepIndex + 1} 步「${currentStepBanner.title}」`
          : `Step ${activeStepIndex + 1} ("${currentStepBanner.title}")`;
    } else {
      focusText = locale === 'zh' ? '整体机制' : 'this overall mechanism';
    }

    const prompt =
      locale === 'zh'
        ? `关于交互图「${spec.title}」中的 ${focusText}${paramSuffix}，我还有一些疑问——请围绕这一部分进一步启发或考考我。`
        : `About ${focusText} in the interactive diagram "${spec.title}"${paramSuffix} — can you probe my understanding or walk me deeper into this part?`;

    setExpanded(false);
    onAskTutor(prompt);
  }

  const KindIcon =
    spec.kind === 'sequence'
      ? ArrowLeftRight
      : spec.kind === 'chart'
        ? Activity
        : GitBranch;
  const kindLabel =
    spec.kind === 'sequence'
      ? t.visualKindSequence
      : spec.kind === 'chart'
        ? t.visualKindChart
        : t.visualKindGraph;

  const renderCardBody = (isModal: boolean) => (
    <div
      className={`overflow-hidden rounded-2xl bg-[var(--bg-surface)] ${
        isModal
          ? 'ui-modal-card flex max-h-[90vh] w-full max-w-6xl flex-col shadow-2xl ring-1 ring-[var(--hairline-strong)]'
          : 'my-3.5'
      }`}
    >
      {/* Header Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--hairline)] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)]">
            <KindIcon className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-[13.5px] font-semibold text-[var(--ink-primary)]">
                {spec.title}
              </span>
              <span className="hidden shrink-0 rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 text-xs font-medium text-[var(--ink-secondary)] sm:inline">
                {kindLabel}
              </span>
            </div>
            {spec.subtitle && (
              <div className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">{spec.subtitle}</div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isDirty && (
            <button
              type="button"
              onClick={handleReset}
              title={t.visualReset}
              className="ui-press inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t.visualReset}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowRaw((v) => !v)}
            title={t.visualRawJson}
            aria-label={t.visualRawJson}
            className={`ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg ${
              showRaw
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                : 'text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
          </button>
          {isModal ? (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              title={t.visualCloseFullscreen}
              aria-label={t.visualCloseFullscreen}
              className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title={t.visualFullscreen}
              aria-label={t.visualFullscreen}
              className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
            >
              <Expand className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live Metrics Strip */}
      {computedMetrics.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-[var(--hairline)] bg-[var(--bg-pane)]/60 px-3.5 py-2">
          {computedMetrics.map((m, idx) => {
            const pal = getTonePalette(m.tone);
            return (
              <div
                key={idx}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs ${pal.pillClass}`}
              >
                <span className="opacity-85">{m.label}</span>
                <span className="tabular-nums-mono font-semibold">{m.displayValue}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Main Interactive Canvas (or Raw DSL preview) */}
      <div className={isModal ? 'min-h-0 flex-1 overflow-y-auto' : ''}>
        {showRaw ? (
          <pre className="max-h-72 overflow-auto bg-[var(--bg-code)] p-3.5 font-mono text-xs leading-relaxed text-[var(--ink-primary)]">
            {raw}
          </pre>
        ) : spec.kind === 'graph' ? (
          <GraphCanvas
            spec={spec}
            scope={scope}
            activeStepIndex={activeStepIndex}
            selected={selected}
            onSelect={setSelected}
            dragOffsets={dragOffsets}
            onDragNode={(nodeId, dx, dy) =>
              setDragOffsets((prev) => ({ ...prev, [nodeId]: { dx, dy } }))
            }
            expanded={isModal}
          />
        ) : spec.kind === 'sequence' ? (
          <SequenceCanvas
            spec={spec}
            scope={scope}
            visibleMessages={visibleSequenceMessages}
            activeStepIndex={activeStepIndex}
            selected={selected}
            onSelect={setSelected}
            onJumpStep={(idx) => {
              setPlaying(false);
              setActiveStepIndex(idx);
            }}
            expanded={isModal}
          />
        ) : (
          <ChartCanvas
            spec={spec}
            scope={scope}
            xProbe={xProbe}
            onChangeXProbe={setXProbe}
            selected={selected}
            onSelect={setSelected}
            expanded={isModal}
          />
        )}
      </div>

      {/* Step Playback Bar & Step Narration */}
      {totalSteps > 0 && (
        <div className="border-t border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={activeStepIndex <= 0}
                onClick={() => {
                  setPlaying(false);
                  setActiveStepIndex((prev) => Math.max(0, prev - 1));
                }}
                aria-label={t.visualPrevStep}
                className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-canvas)]/70 text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35"
              >
                <SkipBack className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={totalSteps <= 1}
                onClick={handleTogglePlay}
                aria-label={playing ? t.visualPause : t.visualPlay}
                className="ui-press inline-flex h-7 items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-35"
              >
                {playing ? (
                  <>
                    <Pause className="h-3 w-3" />
                    <span>{t.visualPause}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-3 w-3" />
                    <span>{t.visualPlay}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={activeStepIndex >= totalSteps - 1}
                onClick={() => {
                  setPlaying(false);
                  setActiveStepIndex((prev) =>
                    prev < 0 ? 0 : Math.min(totalSteps - 1, prev + 1),
                  );
                }}
                aria-label={t.visualNextStep}
                className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--bg-canvas)]/70 text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-35"
              >
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Interactive Step Scrubber */}
            <div className="flex min-w-[80px] flex-1 items-center gap-1.5">
              {Array.from({ length: totalSteps }).map((_, idx) => {
                const active = activeStepIndex === idx;
                const passed = activeStepIndex >= 0 && idx < activeStepIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setPlaying(false);
                      setActiveStepIndex(idx);
                    }}
                    title={`${t.visualStep} ${idx + 1}`}
                    aria-label={`${t.visualStep} ${idx + 1}`}
                    className={`h-1.5 flex-1 rounded-full transition-colors duration-150 ${
                      active
                        ? 'bg-[var(--accent)]'
                        : passed
                          ? 'bg-[var(--accent)]/45 hover:bg-[var(--accent)]/70'
                          : 'bg-[var(--bg-surface-active)] hover:bg-[var(--ink-muted)]/50'
                    }`}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 text-xs text-[var(--ink-secondary)]">
              <span className="tabular-nums-mono">
                {activeStepIndex >= 0 ? `${activeStepIndex + 1}/${totalSteps}` : t.visualOverview}
              </span>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false);
                  setActiveStepIndex((prev) => (prev < 0 ? 0 : -1));
                }}
                className={`ui-press rounded-md px-2 py-0.5 text-xs font-medium ${
                  activeStepIndex < 0
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'bg-[var(--bg-canvas)]/70 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
                }`}
              >
                {t.visualShowAll}
              </button>
              <button
                type="button"
                onClick={() => setSpeedIdx((i) => (i + 1) % SPEED_OPTIONS.length)}
                className="ui-press rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 tabular-nums-mono text-xs text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
              >
                {speed}x
              </button>
            </div>
          </div>

          {currentStepBanner && (
            <div className="mt-2.5 rounded-xl bg-[var(--bg-canvas)]/75 px-3 py-2 text-xs leading-relaxed">
              <span className="font-semibold text-[var(--accent-ink)]">
                {activeStepIndex + 1}. {currentStepBanner.title}
              </span>
              {currentStepBanner.explain && (
                <span className="ml-1.5 text-[var(--ink-secondary)]">
                  {currentStepBanner.explain}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Interactive Parameters Strip */}
      {spec.params.length > 0 && (
        <div className="grid grid-cols-1 gap-2 border-t border-[var(--hairline)] bg-[var(--bg-pane)]/60 px-3.5 py-2.5 sm:grid-cols-2">
          {spec.params.map((p) => {
            const cur = paramValues[p.id] ?? p.value;
            if (p.type === 'toggle') {
              const checked = Boolean(cur);
              return (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs"
                >
                  <span className="truncate text-[var(--ink-primary)]">{p.label}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={checked}
                    onClick={() =>
                      setParamValues((prev) => ({ ...prev, [p.id]: !checked }))
                    }
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
                      checked ? 'bg-[var(--accent)]' : 'bg-[var(--bg-surface-active)]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform duration-200 ${
                        checked ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </label>
              );
            }

            if (p.type === 'select' && p.options) {
              return (
                <div
                  key={p.id}
                  className="flex flex-col gap-1.5 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs"
                >
                  <span className="text-xs text-[var(--ink-secondary)]">{p.label}</span>
                  <div className="flex flex-wrap gap-1">
                    {p.options.map((opt) => {
                      const active = String(cur) === String(opt.value);
                      return (
                        <button
                          key={String(opt.value)}
                          type="button"
                          onClick={() =>
                            setParamValues((prev) => ({ ...prev, [p.id]: opt.value }))
                          }
                          className={`ui-press rounded-md px-2 py-0.5 text-xs ${
                            active
                              ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-ink)]'
                              : 'bg-[var(--bg-canvas)]/70 text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            }

            const numVal = typeof cur === 'number' ? cur : Number(cur) || 0;
            return (
              <div
                key={p.id}
                className="flex flex-col gap-1.5 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[var(--ink-primary)]">{p.label}</span>
                  <span className="tabular-nums-mono font-semibold text-[var(--accent-ink)]">
                    {formatVisualNumber(numVal)}
                    {p.unit ? ` ${p.unit}` : ''}
                  </span>
                </div>
                <input
                  type="range"
                  min={p.min ?? 0}
                  max={p.max ?? 100}
                  step={p.step ?? 1}
                  value={numVal}
                  onChange={(e) =>
                    setParamValues((prev) => ({
                      ...prev,
                      [p.id]: Number(e.target.value),
                    }))
                  }
                  className="h-1.5 w-full cursor-pointer accent-[var(--accent)]"
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Inspector + Socratic Tutor Loop Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs">
        <div className="flex min-w-0 flex-1 items-start gap-1.5 text-[var(--ink-muted)]">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {selected ? (
            <div className="min-w-0 leading-relaxed">
              <span className="font-semibold text-[var(--ink-primary)]">{selected.label}</span>
              {selected.value && (
                <span className="ml-1.5 rounded bg-[var(--bg-canvas)] px-1.5 py-0.5 tabular-nums-mono text-xs text-[var(--accent-ink)]">
                  {selected.value}
                </span>
              )}
              {selected.detail && (
                <span className="ml-1.5 text-[var(--ink-secondary)]">{selected.detail}</span>
              )}
            </div>
          ) : (
            <span className="truncate">
              {spec.kind === 'graph'
                ? t.visualHintGraph
                : spec.kind === 'sequence'
                  ? t.visualHintSequence
                  : t.visualHintChart}
            </span>
          )}
        </div>

        {onAskTutor && (
          <button
            type="button"
            onClick={handleAskTutorAboutState}
            className="ui-press inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[var(--accent-soft)] px-2.5 py-1 text-xs font-medium text-[var(--accent-ink)] hover:bg-[var(--accent-soft-hover)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>{t.visualAskTutor}</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      {renderCardBody(false)}
      {expanded &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={spec.title}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
            onClick={(e) => {
              if (e.target === e.currentTarget) setExpanded(false);
            }}
          >
            {renderCardBody(true)}
          </div>,
          document.body,
        )}
    </>
  );
}
