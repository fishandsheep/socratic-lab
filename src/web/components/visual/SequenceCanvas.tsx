import { useEffect, useId, useMemo, useState } from 'react';
import type { VisualSequenceMessage, VisualSequenceSpec } from '../../../shared/visual.js';
import {
  evalVisualCondition,
  interpolateVisualText,
  type ExprScope,
} from '../../../shared/visualExpr.js';
import { prefersReducedMotion, subscribeFrame } from '../../streaming/rafHub.js';
import type { SelectedVisualItem } from './GraphCanvas.js';
import { getTonePalette } from './themeTokens.js';

interface SequenceCanvasProps {
  spec: VisualSequenceSpec;
  scope: ExprScope;
  visibleMessages: VisualSequenceMessage[];
  activeStepIndex: number; // 0..visibleMessages.length-1, or -1 for show-all overview
  selected: SelectedVisualItem | null;
  onSelect: (item: SelectedVisualItem | null) => void;
  onJumpStep: (stepIdx: number) => void;
  expanded?: boolean;
}

export function SequenceCanvas({
  spec,
  scope,
  visibleMessages,
  activeStepIndex,
  selected,
  onSelect,
  onJumpStep,
  expanded = false,
}: SequenceCanvasProps) {
  const uid = useId().replace(/:/g, '');
  const [packetPhase, setPacketPhase] = useState(0);

  const showAll = activeStepIndex < 0;
  const maxShownIdx = showAll
    ? visibleMessages.length - 1
    : Math.min(activeStepIndex, visibleMessages.length - 1);

  // Compute cumulative actor state badges up to the active step
  const actorStates = useMemo(() => {
    const map: Record<string, string> = {};
    for (let i = 0; i <= maxShownIdx; i++) {
      const st = visibleMessages[i]?.state;
      if (!st) continue;
      for (const [actorId, label] of Object.entries(st)) {
        map[actorId] = interpolateVisualText(label, scope);
      }
    }
    return map;
  }, [visibleMessages, maxShownIdx, scope]);

  // Animate packet dot along the currently active sequence arrow
  const activeMsg = !showAll ? visibleMessages[activeStepIndex] : null;
  useEffect(() => {
    if (!activeMsg) return;
    if (prefersReducedMotion()) {
      setPacketPhase(0.5);
      return;
    }
    let elapsed = 0;
    return subscribeFrame((_now, dt) => {
      elapsed = (elapsed + dt * 0.85) % 1;
      setPacketPhase(elapsed);
    });
  }, [activeMsg?.id]);

  const actorCount = Math.max(1, spec.actors.length);
  const colSpacing = Math.max(150, Math.min(220, 620 / actorCount));
  const padX = 96;
  const width = Math.max(460, padX * 2 + (actorCount - 1) * colSpacing);
  const headerY = 24;
  const headerH = 44;
  const rowStartY = 108;
  const rowGap = 48;
  const height = Math.max(210, rowStartY + visibleMessages.length * rowGap + 34);

  const actorX = useMemo(() => {
    const map: Record<string, number> = {};
    spec.actors.forEach((a, i) => {
      map[a.id] = padX + i * colSpacing;
    });
    return map;
  }, [spec.actors, colSpacing]);

  const tones: Array<'neutral' | 'blue' | 'emerald' | 'amber' | 'violet' | 'rose'> = [
    'neutral',
    'blue',
    'emerald',
    'amber',
    'violet',
    'rose',
  ];

  const maxHeightClass = expanded ? 'h-[58vh] min-h-[340px]' : 'max-h-[380px] min-h-[210px]';

  return (
    <div className="overflow-x-auto bg-[var(--vis-canvas-bg)]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={`mx-auto block w-full select-none ${maxHeightClass}`}
      >
        <defs>
          {tones.map((tone) => {
            const pal = getTonePalette(tone);
            return (
              <marker
                key={tone}
                id={`seq-arrow-${uid}-${tone}`}
                viewBox="0 0 10 10"
                refX="8.5"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto"
              >
                <path d="M 1 1.5 L 9 5 L 1 8.5 z" fill={pal.accent} />
              </marker>
            );
          })}
        </defs>

        {/* Vertical Lifelines */}
        {spec.actors.map((actor) => {
          const x = actorX[actor.id];
          const pal = getTonePalette(actor.tone);
          const stateBadge = actorStates[actor.id];
          const isSelected = selected?.kind === 'actor' && selected.id === actor.id;
          const cardW = Math.min(138, Math.max(96, actor.label.length * 9 + 28));

          return (
            <g key={actor.id}>
              <line
                x1={x}
                y1={headerY + headerH + (stateBadge ? 22 : 4)}
                x2={x}
                y2={height - 18}
                stroke={pal.stroke}
                strokeWidth="1.4"
                strokeDasharray="4 4"
                opacity="0.65"
              />

              {/* Actor Card */}
              <g
                className="cursor-pointer"
                onClick={() =>
                  onSelect({
                    kind: 'actor',
                    id: actor.id,
                    label: interpolateVisualText(actor.label, scope),
                    value: stateBadge,
                    detail: actor.detail ?? actor.sub,
                  })
                }
              >
                <rect
                  x={x - cardW / 2}
                  y={headerY}
                  width={cardW}
                  height={headerH}
                  rx="10"
                  fill={pal.fill}
                  stroke={isSelected ? pal.accent : pal.stroke}
                  strokeWidth={isSelected ? 2 : 1.2}
                />
                <rect
                  x={x - cardW / 2 + 12}
                  y={headerY}
                  width={cardW - 24}
                  height="2.5"
                  rx="1.25"
                  fill={pal.accent}
                />
                <text
                  x={x}
                  y={headerY + (actor.sub ? 20 : 26)}
                  textAnchor="middle"
                  fill={pal.text}
                  fontSize="12"
                  fontWeight="600"
                >
                  {interpolateVisualText(actor.label, scope)}
                </text>
                {actor.sub && (
                  <text
                    x={x}
                    y={headerY + 35}
                    textAnchor="middle"
                    fill="var(--vis-muted)"
                    fontSize="9.8"
                  >
                    {interpolateVisualText(actor.sub, scope)}
                  </text>
                )}
              </g>

              {/* Live Actor State Pill */}
              {stateBadge && (
                <g transform={`translate(${x}, ${headerY + headerH + 14})`}>
                  <rect
                    x={-Math.max(36, stateBadge.length * 4 + 10)}
                    y={-9}
                    width={Math.max(72, stateBadge.length * 8 + 20)}
                    height="17"
                    rx="6"
                    fill={pal.badgeBg}
                    stroke={pal.accent}
                    strokeWidth="0.8"
                  />
                  <text
                    textAnchor="middle"
                    y="3"
                    fill={pal.badgeText}
                    fontSize="9.8"
                    fontWeight="600"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {stateBadge}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Sequence Message Arrows */}
        {visibleMessages.map((msg, idx) => {
          const fromX = actorX[msg.from];
          const toX = actorX[msg.to];
          if (fromX === undefined || toX === undefined) return null;

          const y = rowStartY + idx * rowGap;
          const isFuture = !showAll && idx > activeStepIndex;
          const isCurrent = !showAll && idx === activeStepIndex;
          const isSelected = selected?.kind === 'message' && selected.id === msg.id;

          const isLost = msg.style === 'lost';
          const toneKey = msg.tone ?? (isLost ? 'rose' : isCurrent ? 'amber' : 'blue');
          const pal = getTonePalette(toneKey);
          const displayLabel = interpolateVisualText(msg.label, scope);

          const isSelf = msg.from === msg.to;
          const dir = toX >= fromX ? 1 : -1;
          const endX = isLost ? fromX + (toX - fromX) * 0.62 : toX - dir * 8;
          const midX = isSelf ? fromX + 46 : (fromX + endX) / 2;

          // Packet dot coordinates for active step
          const pktT = isLost ? Math.min(packetPhase, 0.92) : packetPhase;
          const pktX = isSelf
            ? fromX + Math.sin(pktT * Math.PI) * 44
            : fromX + (endX - fromX) * pktT;
          const pktY = isSelf ? y + pktT * 22 : y;

          return (
            <g
              key={msg.id}
              opacity={isFuture ? 0.2 : 1}
              className="cursor-pointer transition-opacity duration-200"
              onClick={() => {
                onJumpStep(idx);
                onSelect({
                  kind: 'message',
                  id: msg.id,
                  label: displayLabel,
                  detail: msg.detail ? interpolateVisualText(msg.detail, scope) : undefined,
                });
              }}
            >
              {/* Active Row Band Highlight */}
              {(isCurrent || isSelected) && (
                <rect
                  x="14"
                  y={y - 22}
                  width={width - 28}
                  height="38"
                  rx="8"
                  fill={pal.groupBg}
                  stroke={pal.groupStroke}
                  strokeWidth="0.9"
                />
              )}

              {/* Step Number Pill */}
              <circle
                cx="28"
                cy={y}
                r="9.5"
                fill={isCurrent ? pal.accent : 'var(--vis-label-bg)'}
                stroke={pal.stroke}
                strokeWidth="0.9"
              />
              <text
                x="28"
                y={y + 3.2}
                textAnchor="middle"
                fill={isCurrent ? '#09090b' : 'var(--vis-muted)'}
                fontSize="9.5"
                fontWeight="700"
                fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              >
                {idx + 1}
              </text>

              {isSelf ? (
                <path
                  d={`M ${fromX + 4} ${y - 6} C ${fromX + 54} ${y - 6}, ${fromX + 54} ${y + 18}, ${fromX + 8} ${y + 18}`}
                  fill="none"
                  stroke={pal.accent}
                  strokeWidth={isCurrent || isSelected ? 2.2 : 1.5}
                  strokeDasharray={msg.style === 'dashed' ? '5 4' : undefined}
                  markerEnd={`url(#seq-arrow-${uid}-${toneKey})`}
                />
              ) : (
                <>
                  <line
                    x1={fromX + dir * 4}
                    y1={y}
                    x2={endX}
                    y2={y}
                    stroke={pal.accent}
                    strokeWidth={isCurrent || isSelected ? 2.3 : 1.6}
                    strokeDasharray={
                      msg.style === 'dashed' || isLost ? '6 4' : undefined
                    }
                    markerEnd={isLost ? undefined : `url(#seq-arrow-${uid}-${toneKey})`}
                  />
                  {isLost && (
                    <g transform={`translate(${endX}, ${y})`}>
                      <line
                        x1="-6"
                        y1="-6"
                        x2="6"
                        y2="6"
                        stroke={pal.accent}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <line
                        x1="6"
                        y1="-6"
                        x2="-6"
                        y2="6"
                        stroke={pal.accent}
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                    </g>
                  )}
                </>
              )}

              {/* Message Label */}
              <g transform={`translate(${midX}, ${y - 11})`}>
                <rect
                  x={-Math.max(32, displayLabel.length * 4 + 10)}
                  y={-9.5}
                  width={Math.max(64, displayLabel.length * 8 + 20)}
                  height="17"
                  rx="5"
                  fill="var(--vis-label-bg)"
                />
                <text
                  textAnchor="middle"
                  y="2.5"
                  fill="var(--vis-text)"
                  fontSize="11"
                  fontWeight={isCurrent ? '600' : '500'}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {displayLabel}
                </text>
              </g>

              {/* Animated Packet Dot on Current Step */}
              {isCurrent && (
                <g transform={`translate(${pktX}, ${pktY})`} pointerEvents="none">
                  <circle r="8" fill={pal.accent} opacity="0.24" />
                  <circle r="4.2" fill={pal.accent} stroke="var(--vis-canvas-bg)" strokeWidth="1.4" />
                </g>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

export function filterVisibleSequenceMessages(
  spec: VisualSequenceSpec,
  scope: ExprScope,
): VisualSequenceMessage[] {
  return spec.messages.filter((m) => evalVisualCondition(m.when, scope));
}
