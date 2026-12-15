import { useEffect, useRef, useState } from 'react';
import { subscribeFrame, usePrefersReducedMotion } from './rafHub.js';

interface WaitRoseProps {
  /** True while waiting for the first streamed chunk. */
  waiting: boolean;
  /** Accessible label shown beside the figure ("Thinking" / "思考中"). */
  label: string;
  /** Optional override for the 300ms skip delay (ms). Default 300ms. */
  delayMs?: number;
}

const LOGICAL_SIZE = 64;
const CENTER = 32;
const RADIUS = 26;
const GUIDE_WIDTH = 2.4;
const GUIDE_ALPHA = 0.18;
const ANGULAR_SPEED = 2; // rad/s
const TRAIL_LENGTH = 1.6; // rad
const TRAIL_SEGMENTS = 36;
const CSS_SIZE = 20; // 1.5x a 13px label

function rosePoint(theta: number): [number, number] {
  const r = RADIUS * Math.cos(3 * theta);
  return [CENTER + r * Math.cos(theta), CENTER + r * Math.sin(theta)];
}

function drawRose(
  ctx: CanvasRenderingContext2D,
  inkColor: string,
  headTheta: number | null,
): void {
  ctx.clearRect(0, 0, LOGICAL_SIZE, LOGICAL_SIZE);

  // Full r = cos(3θ) guide curve (θ ∈ [0, π] traces all 3 petals cleanly)
  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.globalAlpha = GUIDE_ALPHA;
  ctx.lineWidth = GUIDE_WIDTH;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  const guideSteps = 180;
  for (let i = 0; i <= guideSteps; i++) {
    const theta = (i / guideSteps) * Math.PI;
    const [x, y] = rosePoint(theta);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  if (headTheta === null) return;

  // Single tapered trail from tail (s=0) to head (s=1), round caps, no ball
  ctx.save();
  ctx.strokeStyle = inkColor;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < TRAIL_SEGMENTS; i++) {
    const s0 = i / TRAIL_SEGMENTS;
    const s1 = (i + 1) / TRAIL_SEGMENTS;
    const sMid = (s0 + s1) * 0.5;
    const t0 = headTheta - (1 - s0) * TRAIL_LENGTH;
    const t1 = headTheta - (1 - s1) * TRAIL_LENGTH;
    const [x0, y0] = rosePoint(t0);
    const [x1, y1] = rosePoint(t1);

    ctx.globalAlpha = Math.pow(sMid, 1.8);
    ctx.lineWidth = 0.4 + 7 * Math.pow(sMid, 0.9);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Section 1 Wait indicator:
 * - r = cos 3θ rose in a 64-unit square at 2x-3x DPR, rendered at 20px beside a 13px label
 * - Skipped completely if the first chunk arrives within 300ms
 * - Fades in over 280ms from scale(0.9), fades out over 200ms when first chunk arrives
 * - Respects prefers-reduced-motion (still rose, no shimmer)
 */
export function WaitRose({ waiting, label, delayMs = 300 }: WaitRoseProps) {
  const reducedMotion = usePrefersReducedMotion();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [phase, setPhase] = useState<'hidden' | 'entering' | 'visible' | 'exiting'>('hidden');

  useEffect(() => {
    if (waiting) {
      const timer = setTimeout(() => {
        setPhase('entering');
        requestAnimationFrame(() => {
          setPhase((curr) => (curr === 'entering' ? 'visible' : curr));
        });
      }, delayMs);
      return () => clearTimeout(timer);
    }

    setPhase((curr) => (curr === 'hidden' ? 'hidden' : 'exiting'));
    const exitTimer = setTimeout(() => {
      setPhase('hidden');
    }, 210);
    return () => clearTimeout(exitTimer);
  }, [waiting, delayMs]);

  useEffect(() => {
    if (phase === 'hidden') return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.max(2, Math.min(3, Math.ceil(window.devicePixelRatio || 2)));
    canvas.width = LOGICAL_SIZE * dpr;
    canvas.height = LOGICAL_SIZE * dpr;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const scale = dpr;
    const inkColor =
      getComputedStyle(canvas).color || '#e4e4e7';

    const renderFrame = (theta: number | null) => {
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      drawRose(ctx, inkColor, theta);
    };

    if (reducedMotion) {
      renderFrame(null);
      return;
    }

    let elapsedSec = 0;
    renderFrame(0);
    const unsub = subscribeFrame((_now, dtSec) => {
      elapsedSec += dtSec;
      renderFrame(elapsedSec * ANGULAR_SPEED);
    });

    return unsub;
  }, [phase, reducedMotion]);

  if (phase === 'hidden') return null;

  const isVisible = phase === 'visible';
  const transitionStyle =
    phase === 'exiting'
      ? 'opacity 200ms cubic-bezier(0, 0, 0.2, 1), transform 200ms cubic-bezier(0, 0, 0.2, 1)'
      : 'opacity 280ms cubic-bezier(0, 0, 0.2, 1), transform 280ms cubic-bezier(0, 0, 0.2, 1)';

  return (
    <span
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 text-[13px] leading-none text-zinc-200 select-none"
      style={{
        opacity: isVisible ? 1 : 0,
        transform: isVisible ? 'scale(1)' : 'scale(0.9)',
        transition: reducedMotion ? 'none' : transitionStyle,
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        width={LOGICAL_SIZE * 2}
        height={LOGICAL_SIZE * 2}
        style={{ width: CSS_SIZE, height: CSS_SIZE }}
        className="shrink-0 text-zinc-200"
      />
      <span className={reducedMotion ? 'text-zinc-300' : 'stream-shimmer-label'}>
        {label}
      </span>
    </span>
  );
}
