import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Maximize, ZoomIn, ZoomOut } from 'lucide-react';
import type {
  VisualEdge,
  VisualGraphSpec,
  VisualNode,
  VisualNodePatch,
} from '../../../shared/visual.js';
import {
  evalVisualCondition,
  interpolateVisualText,
  type ExprScope,
} from '../../../shared/visualExpr.js';
import { prefersReducedMotion, subscribeFrame } from '../../streaming/rafHub.js';
import {
  computeEdgeCurve,
  computeGraphLayout,
  computeGroupBoxes,
  evalCubicBezier,
  measureNodeBox,
  type EdgeCurve,
  type NodeBox,
} from './graphLayout.js';
import { getTonePalette } from './themeTokens.js';

export interface SelectedVisualItem {
  kind: 'node' | 'edge' | 'actor' | 'message' | 'series' | 'bar';
  id: string;
  label: string;
  value?: string;
  detail?: string;
}

interface GraphCanvasProps {
  spec: VisualGraphSpec;
  scope: ExprScope;
  activeStepIndex: number; // -1 means overview (no step active)
  selected: SelectedVisualItem | null;
  onSelect: (item: SelectedVisualItem | null) => void;
  dragOffsets: Record<string, { dx: number; dy: number }>;
  onDragNode: (nodeId: string, dx: number, dy: number) => void;
  expanded?: boolean;
}

export function GraphCanvas({
  spec,
  scope,
  activeStepIndex,
  selected,
  onSelect,
  dragOffsets,
  onDragNode,
  expanded = false,
}: GraphCanvasProps) {
  const uid = useId().replace(/:/g, '');
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [packetPhase, setPacketPhase] = useState(0);

  const dragStateRef = useRef<{
    mode: 'node' | 'pan';
    nodeId?: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    moved: boolean;
  } | null>(null);

  // Accumulate step patches from step 0..activeStepIndex
  const effectiveNodes = useMemo(() => {
    const patches = new Map<string, VisualNodePatch>();
    if (activeStepIndex >= 0 && spec.steps.length > 0) {
      const limit = Math.min(activeStepIndex, spec.steps.length - 1);
      for (let i = 0; i <= limit; i++) {
        const p = spec.steps[i]?.patch;
        if (!p) continue;
        for (const [nid, nodePatch] of Object.entries(p)) {
          patches.set(nid, { ...(patches.get(nid) ?? {}), ...nodePatch });
        }
      }
    }

    return spec.nodes.map((node) => {
      const p = patches.get(node.id);
      const merged: VisualNode = p ? { ...node, ...p } : node;
      const visible = evalVisualCondition(merged.when, scope);
      return {
        ...merged,
        visible,
        displayLabel: interpolateVisualText(merged.label, scope),
        displaySub: merged.sub ? interpolateVisualText(merged.sub, scope) : undefined,
        displayValue:
          merged.value !== undefined
            ? interpolateVisualText(merged.value, scope)
            : undefined,
        displaySlots: merged.slots?.map((s) => interpolateVisualText(s, scope)),
      };
    });
  }, [spec.nodes, spec.steps, activeStepIndex, scope]);

  const effectiveEdges = useMemo(() => {
    return spec.edges.map((edge) => ({
      ...edge,
      visible: evalVisualCondition(edge.when, scope),
      displayLabel: edge.label ? interpolateVisualText(edge.label, scope) : undefined,
    }));
  }, [spec.edges, scope]);

  // Base layout computed once from spec structure (stable across dragging/stepping)
  const baseLayout = useMemo(
    () => computeGraphLayout(spec.nodes, spec.edges, spec.groups, spec.layout),
    [spec.nodes, spec.edges, spec.groups, spec.layout],
  );

  // Merge live dynamic node dimensions + user drag offsets
  const boxes = useMemo(() => {
    const next: Record<string, NodeBox> = {};
    for (const n of effectiveNodes) {
      const base = baseLayout.boxes[n.id];
      if (!base) continue;
      const off = dragOffsets[n.id];
      const measured = measureNodeBox({
        label: n.displayLabel,
        sub: n.displaySub,
        value: n.displayValue,
        slots: n.displaySlots,
      });
      next[n.id] = {
        id: n.id,
        x: base.x + (off?.dx ?? 0),
        y: base.y + (off?.dy ?? 0),
        w: Math.max(base.w, measured.w),
        h: Math.max(base.h, measured.h),
      };
    }
    return next;
  }, [baseLayout.boxes, dragOffsets, effectiveNodes]);

  const groups = useMemo(
    () => computeGroupBoxes(spec.groups, spec.nodes, boxes),
    [spec.groups, spec.nodes, boxes],
  );

  // Compute Bezier curves for all edges
  const edgeCurves = useMemo(() => {
    const pairSet = new Set(effectiveEdges.map((e) => `${e.from}->${e.to}`));
    const pairCounts = new Map<string, number>();
    const map = new Map<string, EdgeCurve>();

    for (const edge of effectiveEdges) {
      const key = `${edge.from}->${edge.to}`;
      const idx = pairCounts.get(key) ?? 0;
      pairCounts.set(key, idx + 1);
      const hasRev = edge.from !== edge.to && pairSet.has(`${edge.to}->${edge.from}`);
      const curve = computeEdgeCurve(edge, boxes, hasRev, idx);
      if (curve) map.set(edge.id, curve);
    }
    return map;
  }, [effectiveEdges, boxes]);

  const currentStep =
    activeStepIndex >= 0 && activeStepIndex < spec.steps.length
      ? spec.steps[activeStepIndex]
      : null;

  const activeSet = useMemo(() => {
    const set = new Set<string>();
    if (currentStep?.active) {
      for (const id of currentStep.active) set.add(id);
    }
    if (currentStep?.packets) {
      for (const p of currentStep.packets) {
        set.add(p.from);
        set.add(p.to);
        set.add(`${p.from}->${p.to}`);
      }
    }
    return set;
  }, [currentStep]);

  const dimSet = useMemo(() => new Set(currentStep?.dim ?? []), [currentStep]);
  const hasActiveStepFilter = activeSet.size > 0;

  // Animate moving packets when current step defines packets
  const hasPackets = Boolean(currentStep?.packets && currentStep.packets.length > 0);
  useEffect(() => {
    if (!hasPackets) return;
    if (prefersReducedMotion()) {
      setPacketPhase(0.5);
      return;
    }
    let elapsed = 0;
    return subscribeFrame((_now, dt) => {
      elapsed = (elapsed + dt * 0.72) % 1;
      setPacketPhase(elapsed);
    });
  }, [hasPackets, activeStepIndex]);

  const viewW = baseLayout.width / zoom;
  const viewH = baseLayout.height / zoom;
  const viewX = (baseLayout.width - viewW) / 2 - pan.x;
  const viewY = (baseLayout.height - viewH) / 2 - pan.y;

  function clientDeltaToSvg(dxClient: number, dyClient: number): { dx: number; dy: number } {
    const svg = svgRef.current;
    if (!svg) return { dx: dxClient, dy: dyClient };
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { dx: dxClient, dy: dyClient };
    const scale = Math.max(viewW / rect.width, viewH / rect.height);
    return { dx: dxClient * scale, dy: dyClient * scale };
  }

  function handleNodePointerDown(
    e: ReactPointerEvent<SVGGElement>,
    nodeId: string,
  ) {
    e.stopPropagation();
    const off = dragOffsets[nodeId] ?? { dx: 0, dy: 0 };
    dragStateRef.current = {
      mode: 'node',
      nodeId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: off.dx,
      origY: off.dy,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handleBgPointerDown(e: ReactPointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return;
    dragStateRef.current = {
      mode: 'pan',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: pan.x,
      origY: pan.y,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: ReactPointerEvent<SVGElement>) {
    const st = dragStateRef.current;
    if (!st) return;
    const dxRaw = e.clientX - st.startClientX;
    const dyRaw = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dxRaw, dyRaw) >= 4) {
      st.moved = true;
    }
    if (!st.moved) return;

    const { dx, dy } = clientDeltaToSvg(dxRaw, dyRaw);
    if (st.mode === 'node' && st.nodeId) {
      onDragNode(st.nodeId, st.origX + dx, st.origY + dy);
    } else if (st.mode === 'pan') {
      setPan({ x: st.origX + dx, y: st.origY + dy });
    }
  }

  function handlePointerUp(
    e: ReactPointerEvent<SVGElement>,
    clickedNode?: (typeof effectiveNodes)[number],
  ) {
    const st = dragStateRef.current;
    dragStateRef.current = null;
    if (st && !st.moved) {
      if (clickedNode) {
        onSelect({
          kind: 'node',
          id: clickedNode.id,
          label: clickedNode.displayLabel,
          value: clickedNode.displayValue,
          detail: clickedNode.detail ?? clickedNode.displaySub,
        });
      } else if (st.mode === 'pan') {
        onSelect(null);
      }
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore release failure
    }
  }

  function handleEdgeClick(edge: (typeof effectiveEdges)[number]) {
    onSelect({
      kind: 'edge',
      id: edge.id,
      label: edge.displayLabel || `${edge.from} → ${edge.to}`,
      detail: edge.detail,
    });
  }

  const tones: Array<'neutral' | 'blue' | 'emerald' | 'amber' | 'violet' | 'rose'> = [
    'neutral',
    'blue',
    'emerald',
    'amber',
    'violet',
    'rose',
  ];

  // Resolve packet trajectories (reuse matching edge curve or synthesize a smooth arc)
  const packetDots = useMemo(() => {
    if (!currentStep?.packets) return [];
    return currentStep.packets
      .map((pkt, idx) => {
        const directEdge = effectiveEdges.find(
          (e) => e.from === pkt.from && e.to === pkt.to && e.visible,
        );
        const curve =
          (directEdge ? edgeCurves.get(directEdge.id) : null) ??
          computeEdgeCurve(
            {
              id: `pkt-${idx}`,
              from: pkt.from,
              to: pkt.to,
              style: 'solid',
            } as VisualEdge,
            boxes,
            false,
            0,
          );
        if (!curve) return null;
        const pos = evalCubicBezier(curve.p0, curve.p1, curve.p2, curve.p3, packetPhase);
        return {
          key: `${pkt.from}-${pkt.to}-${idx}`,
          x: pos.x,
          y: pos.y,
          label: pkt.label ? interpolateVisualText(pkt.label, scope) : undefined,
          tone: pkt.tone ?? 'amber',
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [currentStep, effectiveEdges, edgeCurves, boxes, packetPhase, scope]);

  const maxHeightClass = expanded ? 'h-[58vh] min-h-[340px]' : 'max-h-[380px] min-h-[210px]';

  return (
    <div className="relative overflow-hidden bg-[var(--vis-canvas-bg)]">
      {/* Subtle Zoom Controls */}
      <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1 rounded-lg border border-zinc-800/80 bg-zinc-950/80 p-0.5 backdrop-blur-xs">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          aria-label="Zoom in"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
          className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
          aria-label="Zoom out"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        {(zoom !== 1 || pan.x !== 0 || pan.y !== 0) && (
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
            aria-label="Fit view"
          >
            <Maximize className="h-3 w-3" />
          </button>
        )}
      </div>

      <svg
        ref={svgRef}
        viewBox={`${viewX} ${viewY} ${viewW} ${viewH}`}
        className={`block w-full select-none touch-none cursor-grab active:cursor-grabbing ${maxHeightClass}`}
        onPointerDown={handleBgPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(e) => handlePointerUp(e)}
      >
        <defs>
          <pattern
            id={`grid-${uid}`}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <circle cx="1" cy="1" r="0.9" fill="var(--vis-dot-grid)" />
          </pattern>
          {tones.map((tone) => {
            const pal = getTonePalette(tone);
            return (
              <marker
                key={tone}
                id={`arrow-${uid}-${tone}`}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill={pal.accent} />
              </marker>
            );
          })}
        </defs>

        {/* Subtle dot grid background */}
        <rect
          x={viewX - 400}
          y={viewY - 400}
          width={viewW + 800}
          height={viewH + 800}
          fill={`url(#grid-${uid})`}
        />

        {/* Group / Zone containers */}
        {groups.map((g) => {
          const pal = getTonePalette(g.tone);
          return (
            <g key={g.id}>
              <rect
                x={g.x}
                y={g.y}
                width={g.w}
                height={g.h}
                rx="14"
                fill={pal.groupBg}
                stroke={pal.groupStroke}
                strokeWidth="1.2"
                strokeDasharray="5 4"
              />
              <text
                x={g.x + 12}
                y={g.y + 19}
                fill={pal.accent}
                fontSize="11"
                fontWeight="600"
                letterSpacing="0.02em"
              >
                {g.label}
              </text>
            </g>
          );
        })}

        {/* Directed / Bidirectional Edges */}
        {effectiveEdges.map((edge) => {
          if (!edge.visible) return null;
          const curve = edgeCurves.get(edge.id);
          if (!curve) return null;

          const isSelected = selected?.kind === 'edge' && selected.id === edge.id;
          const isActive =
            activeSet.has(edge.id) || activeSet.has(`${edge.from}->${edge.to}`);
          const isDimmed =
            dimSet.has(edge.id) ||
            (hasActiveStepFilter &&
              !isActive &&
              !(activeSet.has(edge.from) && activeSet.has(edge.to)));

          const toneKey = isActive
            ? edge.tone ?? 'amber'
            : isSelected
              ? 'amber'
              : edge.tone ?? 'neutral';
          const pal = getTonePalette(toneKey);

          return (
            <g
              key={edge.id}
              opacity={isDimmed ? 0.48 : 1}
              className="cursor-pointer transition-opacity duration-200"
              onClick={(e) => {
                e.stopPropagation();
                handleEdgeClick(edge);
              }}
            >
              {/* Wide invisible hit target for easy clicking */}
              <path
                d={curve.d}
                fill="none"
                stroke="transparent"
                strokeWidth="14"
              />
              <path
                d={curve.d}
                fill="none"
                stroke={pal.accent}
                strokeWidth={isActive || isSelected ? 2.4 : 1.5}
                strokeDasharray={edge.style === 'dashed' ? '6 4' : undefined}
                markerEnd={`url(#arrow-${uid}-${toneKey})`}
                markerStart={
                  edge.style === 'bi' ? `url(#arrow-${uid}-${toneKey})` : undefined
                }
              />
              {edge.displayLabel && (
                <g transform={`translate(${curve.labelX}, ${curve.labelY})`}>
                  <rect
                    x={-Math.max(24, edge.displayLabel.length * 4.2 + 8)}
                    y={-10}
                    width={Math.max(48, edge.displayLabel.length * 8.4 + 16)}
                    height="18"
                    rx="6"
                    fill="var(--vis-label-bg)"
                    stroke={isActive || isSelected ? pal.accent : 'var(--vis-border)'}
                    strokeWidth="0.9"
                  />
                  <text
                    textAnchor="middle"
                    y="2.5"
                    fill="var(--vis-text)"
                    fontSize="10.5"
                    fontWeight={isActive ? '600' : '500'}
                  >
                    {edge.displayLabel}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Interactive Draggable Nodes */}
        {effectiveNodes.map((node) => {
          const box = boxes[node.id];
          if (!box) return null;
          const pal = getTonePalette(node.tone);
          const isSelected = selected?.kind === 'node' && selected.id === node.id;
          const isActive = activeSet.has(node.id);
          const isDimmed =
            !node.visible ||
            dimSet.has(node.id) ||
            (hasActiveStepFilter && !isActive);

          const topY = box.y - box.h / 2;
          let lineY = topY + 22;

          return (
            <g
              key={node.id}
              transform={`translate(${box.x}, ${box.y})`}
              opacity={isDimmed ? 0.62 : 1}
              className="cursor-grab transition-opacity duration-200 active:cursor-grabbing"
              onPointerDown={(e) => handleNodePointerDown(e, node.id)}
              onPointerMove={handlePointerMove}
              onPointerUp={(e) => handlePointerUp(e, node)}
            >
              {/* Active / Selected Halo */}
              {(isActive || isSelected) && (
                <rect
                  x={-box.w / 2 - 4}
                  y={-box.h / 2 - 4}
                  width={box.w + 8}
                  height={box.h + 8}
                  rx="14"
                  fill="none"
                  stroke={isActive ? 'var(--accent)' : pal.accent}
                  strokeWidth="2"
                  opacity="0.78"
                />
              )}

              {/* Card Body */}
              <rect
                x={-box.w / 2}
                y={-box.h / 2}
                width={box.w}
                height={box.h}
                rx="11"
                fill={pal.fill}
                stroke={isSelected ? pal.accent : pal.stroke}
                strokeWidth={isSelected || isActive ? 1.8 : 1.2}
              />

              {/* Subtle Top Tone Bar */}
              <rect
                x={-box.w / 2 + 12}
                y={-box.h / 2}
                width={box.w - 24}
                height="2.5"
                rx="1.25"
                fill={pal.accent}
                opacity="0.85"
              />

              {/* Main Label */}
              <text
                y={lineY - box.y}
                textAnchor="middle"
                fill={pal.text}
                fontSize="12.5"
                fontWeight="600"
              >
                {node.displayLabel}
              </text>

              {/* Optional Subtitle */}
              {node.displaySub && (() => {
                lineY += 16;
                return (
                  <text
                    y={lineY - box.y}
                    textAnchor="middle"
                    fill="var(--vis-muted)"
                    fontSize="10.5"
                  >
                    {node.displaySub}
                  </text>
                );
              })()}

              {/* Optional Live Value / State Badge */}
              {node.displayValue && (() => {
                lineY += 20;
                const bw = Math.min(box.w - 18, Math.max(44, node.displayValue.length * 7.2 + 16));
                return (
                  <g transform={`translate(0, ${lineY - box.y - 4})`}>
                    <rect
                      x={-bw / 2}
                      y={-10}
                      width={bw}
                      height="17"
                      rx="6"
                      fill={pal.badgeBg}
                    />
                    <text
                      y="2"
                      textAnchor="middle"
                      fill={pal.badgeText}
                      fontSize="10.5"
                      fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                      fontWeight="600"
                    >
                      {node.displayValue}
                    </text>
                  </g>
                );
              })()}

              {/* Optional Slots Strip (arrays / stack frames / B-Tree keys / bitfields) */}
              {node.displaySlots && node.displaySlots.length > 0 && (() => {
                lineY += 24;
                const innerW = box.w - 16;
                const slotGap = 3;
                const count = node.displaySlots.length;
                const slotW = (innerW - slotGap * (count - 1)) / count;
                const startX = -innerW / 2;
                return (
                  <g transform={`translate(0, ${lineY - box.y - 12})`}>
                    {node.displaySlots.map((slot, idx) => (
                      <g
                        key={idx}
                        transform={`translate(${startX + idx * (slotW + slotGap)}, 0)`}
                      >
                        <rect
                          width={slotW}
                          height="19"
                          rx="4"
                          fill="var(--vis-slot-bg)"
                          stroke={pal.stroke}
                          strokeWidth="0.9"
                        />
                        <text
                          x={slotW / 2}
                          y="13"
                          textAnchor="middle"
                          fill={pal.text}
                          fontSize="9.8"
                          fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                        >
                          {slot}
                        </text>
                      </g>
                    ))}
                  </g>
                );
              })()}
            </g>
          );
        })}

        {/* Animated Moving Step Packets */}
        {packetDots.map((pkt) => {
          const pal = getTonePalette(pkt.tone);
          return (
            <g key={pkt.key} transform={`translate(${pkt.x}, ${pkt.y})`} pointerEvents="none">
              <circle r="9" fill={pal.accent} opacity="0.24" />
              <circle r="4.8" fill={pal.accent} stroke="var(--vis-canvas-bg)" strokeWidth="1.5" />
              {pkt.label && (
                <g transform="translate(0, -16)">
                  <rect
                    x={-Math.max(22, pkt.label.length * 4 + 7)}
                    y={-9}
                    width={Math.max(44, pkt.label.length * 8 + 14)}
                    height="17"
                    rx="5"
                    fill={pal.badgeBg}
                    stroke={pal.accent}
                    strokeWidth="0.9"
                  />
                  <text
                    textAnchor="middle"
                    y="3"
                    fill={pal.badgeText}
                    fontSize="10"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {pkt.label}
                  </text>
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
