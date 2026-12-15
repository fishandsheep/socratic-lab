import { useEffect, useState } from 'react';

export type FrameCallback = (nowMs: number, dtSec: number) => void;

const frameCallbacks = new Set<FrameCallback>();
let rafId: number | null = null;
let lastFrameMs = 0;

function tick(nowMs: number): void {
  rafId = null;
  if (frameCallbacks.size === 0) return;

  const dtSec = lastFrameMs === 0 ? 1 / 60 : Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
  lastFrameMs = nowMs;

  // Snapshot set so callbacks can safely unsubscribe during iteration
  const current = Array.from(frameCallbacks);
  for (const cb of current) {
    if (frameCallbacks.has(cb)) {
      cb(nowMs, dtSec);
    }
  }

  if (frameCallbacks.size > 0) {
    rafId = requestAnimationFrame(tick);
  } else {
    lastFrameMs = 0;
  }
}

/**
 * Single shared requestAnimationFrame loop for the entire page.
 * Automatically starts on first subscriber and stops cleanly once everything settles.
 */
export function subscribeFrame(cb: FrameCallback): () => void {
  frameCallbacks.add(cb);
  if (rafId === null && typeof requestAnimationFrame === 'function') {
    lastFrameMs = 0;
    rafId = requestAnimationFrame(tick);
  }
  return () => {
    frameCallbacks.delete(cb);
    if (frameCallbacks.size === 0 && rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(rafId);
      rafId = null;
      lastFrameMs = 0;
    }
  };
}

export function getActiveFrameSubscriberCount(): number {
  return frameCallbacks.size;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  return reduced;
}

/**
 * Exact cubic-bezier(0, 0, 0.2, 1) ease-out evaluator for frame-accurate JS animation.
 */
export function easeOut(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Solve x(u) = t for P1=(0,0), P2=(0.2,1) via 4 Newton-Raphson steps
  // x(u) = 3*(1-u)*u^2*0.2 + u^3 = 0.6*u^2 + 0.4*u^3
  let u = t;
  for (let i = 0; i < 4; i++) {
    const x = 0.6 * u * u + 0.4 * u * u * u - t;
    const dx = 1.2 * u + 1.2 * u * u;
    if (Math.abs(dx) < 1e-6) break;
    u = Math.min(1, Math.max(0, u - x / dx));
  }
  // y(u) = 3*(1-u)*u^2*1 + u^3 = 3*u^2 - 2*u^3
  return 3 * u * u - 2 * u * u * u;
}
