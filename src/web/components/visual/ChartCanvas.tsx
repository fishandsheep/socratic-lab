import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { VisualChartSpec } from '../../../shared/visual.js';
import {
  evalVisualNumber,
  formatVisualNumber,
  interpolateVisualText,
  type ExprScope,
} from '../../../shared/visualExpr.js';
import type { SelectedVisualItem } from './GraphCanvas.js';
import { getTonePalette, SERIES_TONE_CYCLE } from './themeTokens.js';

interface ChartCanvasProps {
  spec: VisualChartSpec;
  scope: ExprScope;
  xProbe: number | null;
  onChangeXProbe: (x: number) => void;
  selected: SelectedVisualItem | null;
  onSelect: (item: SelectedVisualItem | null) => void;
  expanded?: boolean;
}

export function ChartCanvas({
  spec,
  scope,
  xProbe,
  onChangeXProbe,
  selected,
  onSelect,
  expanded = false,
}: ChartCanvasProps) {
  const [hiddenSeries, setHiddenSeries] = useState<Set<string>>(() => new Set());
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingProbeRef = useRef(false);

  // BAR CHART MODE
  if (spec.chartType === 'bar') {
    const computedBars = spec.bars.map((bar, idx) => {
      const val = evalVisualNumber(bar.expr, scope) ?? 0;
      const tone = bar.tone ?? SERIES_TONE_CYCLE[idx % SERIES_TONE_CYCLE.length];
      return {
        ...bar,
        tone,
        val,
        displayLabel: interpolateVisualText(bar.label, scope),
      };
    });

    const autoMax = Math.max(
      1,
      ...computedBars.map((b) => Math.max(b.max ?? 0, Math.abs(b.val))),
    );

    return (
      <div className="space-y-2.5 bg-[var(--vis-canvas-bg)] px-4 py-4">
        {computedBars.map((bar) => {
          const pal = getTonePalette(bar.tone);
          const denom = bar.max && bar.max > 0 ? bar.max : autoMax;
          const pct = Math.min(100, Math.max(0, (Math.max(0, bar.val) / denom) * 100));
          const isSelected = selected?.kind === 'bar' && selected.id === bar.id;

          return (
            <button
              key={bar.id}
              type="button"
              onClick={() =>
                onSelect({
                  kind: 'bar',
                  id: bar.id,
                  label: bar.displayLabel,
                  value: `${formatVisualNumber(bar.val)}${bar.unit ? ` ${bar.unit}` : ''}`,
                  detail: bar.detail ? interpolateVisualText(bar.detail, scope) : undefined,
                })
              }
              className={`block w-full rounded-xl border px-3 py-2 text-left transition ${
                isSelected
                  ? 'border-zinc-500 bg-zinc-900/80'
                  : 'border-zinc-800/70 bg-zinc-900/35 hover:border-zinc-700'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-zinc-200">{bar.displayLabel}</span>
                <span
                  className="font-mono text-[11px] font-semibold"
                  style={{ color: pal.accent }}
                >
                  {formatVisualNumber(bar.val)}
                  {bar.unit ? ` ${bar.unit}` : ''}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-800/80">
                <div
                  className="h-full rounded-full transition-all duration-200"
                  style={{
                    width: `${pct.toFixed(1)}%`,
                    backgroundColor: pal.accent,
                  }}
                />
              </div>
            </button>
          );
        })}
      </div>
    );
  }

  // LINE CHART MODE
  const xAxis = spec.x ?? { label: 'x', min: 1, max: 16, samples: 60 };
  const samples = xAxis.samples ?? 60;

  const seriesData = useMemo(() => {
    return spec.series.map((s, idx) => {
      const tone = s.tone ?? SERIES_TONE_CYCLE[idx % SERIES_TONE_CYCLE.length];
      const points: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= samples; i++) {
        const xv = xAxis.min + ((xAxis.max - xAxis.min) * i) / samples;
        const yv = evalVisualNumber(s.expr, { ...scope, x: xv });
        if (yv !== null && Number.isFinite(yv)) {
          points.push({ x: xv, y: yv });
        }
      }
      return {
        ...s,
        tone,
        displayLabel: interpolateVisualText(s.label, scope),
        points,
      };
    });
  }, [spec.series, xAxis.min, xAxis.max, samples, scope]);

  const visibleSeries = seriesData.filter((s) => !hiddenSeries.has(s.id));

  const { yMin, yMax } = useMemo(() => {
    let lo = spec.y?.min ?? Infinity;
    let hi = spec.y?.max ?? -Infinity;
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
      for (const s of visibleSeries) {
        for (const p of s.points) {
          if (spec.y?.min === undefined) lo = Math.min(lo, p.y);
          if (spec.y?.max === undefined) hi = Math.max(hi, p.y);
        }
      }
    }
    if (!Number.isFinite(lo)) lo = 0;
    if (!Number.isFinite(hi)) hi = 10;
    if (Math.abs(hi - lo) < 1e-6) {
      lo -= 1;
      hi += 1;
    }
    const pad = (hi - lo) * 0.08;
    return {
      yMin: spec.y?.min !== undefined ? spec.y.min : lo > 0 && lo - pad < 0 ? 0 : lo - pad,
      yMax: spec.y?.max !== undefined ? spec.y.max : hi + pad,
    };
  }, [visibleSeries, spec.y?.min, spec.y?.max]);

  const W = 580;
  const H = expanded ? 320 : 236;
  const mLeft = 52;
  const mRight = 22;
  const mTop = 18;
  const mBottom = 38;
  const plotW = W - mLeft - mRight;
  const plotH = H - mTop - mBottom;

  const toSvgX = (xv: number) =>
    mLeft + ((xv - xAxis.min) / Math.max(1e-9, xAxis.max - xAxis.min)) * plotW;
  const toSvgY = (yv: number) =>
    mTop + (1 - (yv - yMin) / Math.max(1e-9, yMax - yMin)) * plotH;

  const activeX =
    xProbe !== null
      ? Math.min(xAxis.max, Math.max(xAxis.min, xProbe))
      : xAxis.min + (xAxis.max - xAxis.min) * 0.5;
  const probeSvgX = toSvgX(activeX);

  const probeReadings = visibleSeries.map((s) => ({
    id: s.id,
    label: s.displayLabel,
    tone: s.tone,
    y: evalVisualNumber(s.expr, { ...scope, x: activeX }),
  }));

  function updateProbeFromPointer(e: ReactPointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * W;
    const ratio = Math.min(1, Math.max(0, (svgX - mLeft) / plotW));
    const nextX = xAxis.min + ratio * (xAxis.max - xAxis.min);
    onChangeXProbe(nextX);
  }

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => yMin + t * (yMax - yMin));
  const xTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => xAxis.min + t * (xAxis.max - xAxis.min));

  return (
    <div className="bg-[var(--vis-canvas-bg)] px-3 py-3">
      {/* Legend & Live Probe Readout */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {seriesData.map((s) => {
            const pal = getTonePalette(s.tone);
            const hidden = hiddenSeries.has(s.id);
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setHiddenSeries((prev) => {
                    const next = new Set(prev);
                    if (next.has(s.id)) next.delete(s.id);
                    else if (next.size < seriesData.length - 1) next.add(s.id);
                    return next;
                  });
                  onSelect({
                    kind: 'series',
                    id: s.id,
                    label: s.displayLabel,
                    detail: s.detail ?? `y = ${s.expr}`,
                  });
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] transition ${
                  hidden
                    ? 'border-zinc-800 bg-zinc-900/30 text-zinc-600 line-through'
                    : 'border-zinc-800/80 bg-zinc-900/70 text-zinc-200 hover:border-zinc-700'
                }`}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: pal.accent }}
                />
                <span>{s.displayLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-zinc-400">
          <span>
            {xAxis.label}={formatVisualNumber(activeX)}
            {xAxis.unit ? xAxis.unit : ''}
          </span>
          {probeReadings.map((r) => {
            const pal = getTonePalette(r.tone);
            return (
              <span key={r.id} style={{ color: pal.accent }}>
                {r.y !== null ? formatVisualNumber(r.y) : '—'}
                {spec.y?.unit ? spec.y.unit : ''}
              </span>
            );
          })}
        </div>
      </div>

      {/* Interactive SVG Plot */}
      <svg
        ref={svgRef}
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full select-none touch-none cursor-crosshair"
        onPointerDown={(e) => {
          draggingProbeRef.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          updateProbeFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (draggingProbeRef.current) updateProbeFromPointer(e);
        }}
        onPointerUp={(e) => {
          draggingProbeRef.current = false;
          try {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              e.currentTarget.releasePointerCapture(e.pointerId);
            }
          } catch {
            // ignore
          }
        }}
      >
        {/* Horizontal Gridlines & Y Ticks */}
        {yTicks.map((yv, idx) => {
          const sy = toSvgY(yv);
          return (
            <g key={idx}>
              <line
                x1={mLeft}
                y1={sy}
                x2={W - mRight}
                y2={sy}
                stroke="var(--vis-border)"
                strokeWidth="0.8"
                strokeDasharray={idx === 0 ? undefined : '3 3'}
              />
              <text
                x={mLeft - 7}
                y={sy + 3.5}
                textAnchor="end"
                fill="var(--vis-muted)"
                fontSize="9.8"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {formatVisualNumber(yv)}
              </text>
            </g>
          );
        })}

        {/* X Ticks */}
        {xTicks.map((xv, idx) => {
          const sx = toSvgX(xv);
          return (
            <g key={idx}>
              <line
                x1={sx}
                y1={mTop + plotH}
                x2={sx}
                y2={mTop + plotH + 4}
                stroke="var(--vis-border)"
                strokeWidth="1"
              />
              <text
                x={sx}
                y={mTop + plotH + 16}
                textAnchor="middle"
                fill="var(--vis-muted)"
                fontSize="9.8"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {formatVisualNumber(xv)}
              </text>
            </g>
          );
        })}

        {/* Axis Titles */}
        <text
          x={mLeft + plotW / 2}
          y={H - 5}
          textAnchor="middle"
          fill="var(--vis-muted)"
          fontSize="10.5"
        >
          {xAxis.label}
          {xAxis.unit ? ` (${xAxis.unit})` : ''}
        </text>
        {spec.y?.label && (
          <text
            x={14}
            y={mTop + plotH / 2}
            textAnchor="middle"
            fill="var(--vis-muted)"
            fontSize="10.5"
            transform={`rotate(-90 14 ${mTop + plotH / 2})`}
          >
            {spec.y.label}
            {spec.y.unit ? ` (${spec.y.unit})` : ''}
          </text>
        )}

        {/* Data Curves */}
        {visibleSeries.map((s) => {
          if (s.points.length < 2) return null;
          const pal = getTonePalette(s.tone);
          const d = s.points
            .map((p, i) => `${i === 0 ? 'M' : 'L'} ${toSvgX(p.x).toFixed(1)} ${toSvgY(p.y).toFixed(1)}`)
            .join(' ');
          return (
            <path
              key={s.id}
              d={d}
              fill="none"
              stroke={pal.accent}
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Interactive X-Probe Crosshair & Points */}
        <line
          x1={probeSvgX}
          y1={mTop}
          x2={probeSvgX}
          y2={mTop + plotH}
          stroke="var(--vis-amber-accent)"
          strokeWidth="1.2"
          strokeDasharray="4 3"
          opacity="0.85"
        />
        {probeReadings.map((r) => {
          if (r.y === null || !Number.isFinite(r.y)) return null;
          const sy = toSvgY(r.y);
          if (sy < mTop - 10 || sy > mTop + plotH + 10) return null;
          const pal = getTonePalette(r.tone);
          return (
            <circle
              key={r.id}
              cx={probeSvgX}
              cy={sy}
              r="4.5"
              fill={pal.accent}
              stroke="var(--vis-canvas-bg)"
              strokeWidth="1.6"
            />
          );
        })}
      </svg>
    </div>
  );
}
