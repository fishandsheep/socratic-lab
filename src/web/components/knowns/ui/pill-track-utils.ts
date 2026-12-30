/**
 * Pure geometry, drag physics, velocity tracking, content-overflow detection,
 * and directional panel transition helpers shared by SegmentedControl and Tabs.
 */
import { rubberBand } from "./motion-utils.js";

/** Movement before a press on the selected item becomes a drag instead of a click. */
export const DRAG_THRESHOLD_PX = 4;
/** Rubber-band resistance limit (px) when dragging past the first or last item. */
export const EDGE_RUBBER_BAND_PX = 28;
/** Coasting projection window (seconds) used on release to pick the snap item. */
export const RELEASE_COAST_SECONDS = 0.08;
/** Subtle scale lift while the thumb is actively grabbed under pointer drag. */
export const DRAG_SCALE = 1.04;
/** Window (ms) over which pointer velocity is sampled for release carry. */
export const VELOCITY_WINDOW_MS = 80;
/** Cap on release speed (px/s) so a single jittery event cannot fling the thumb. */
export const MAX_VELOCITY_PX_S = 4000;
/** Padding kept clear of the edge fade when scrolling the selected item into view. */
export const SCROLL_INSET_PX = 40;
/** Directional entrance travel (px) for TabPanelTransition. */
export const PANEL_SLIDE_OFFSET_PX = 8;

export interface PillMeasure {
  left: number;
  width: number;
}

export interface VelocityTracker {
  push: (x: number, now?: number) => void;
  velocity: (now?: number) => number;
  reset: () => void;
}

/**
 * Tracks recent pointer positions over `windowMs` and computes release speed
 * in px/s, clamped to `[-maxSpeed, maxSpeed]`. If the pointer rested longer
 * than `windowMs` before release, speed is 0.
 */
export function createVelocityTracker(windowMs = VELOCITY_WINDOW_MS, maxSpeed = MAX_VELOCITY_PX_S): VelocityTracker {
  const samples: { x: number; t: number }[] = [];

  const prune = (now: number) => {
    while (samples.length > 0) {
      const oldest = samples[0];
      if (!oldest || now - oldest.t <= windowMs) break;
      samples.shift();
    }
  };

  return {
    push(x: number, now = performance.now()) {
      samples.push({ x, t: now });
      prune(now);
    },
    velocity(now = performance.now()) {
      prune(now);
      if (samples.length < 2) return 0;
      const first = samples[0];
      const last = samples[samples.length - 1];
      if (!first || !last) return 0;
      const dt = last.t - first.t;
      if (dt <= 0) return 0;
      const pxPerSec = ((last.x - first.x) / dt) * 1000;
      return Math.max(-maxSpeed, Math.min(maxSpeed, pxPerSec));
    },
    reset() {
      samples.length = 0;
    },
  };
}

/**
 * Clamps a dragged thumb's left offset between `min` and `max`, applying smooth
 * hyperbolic rubber-band resistance (`k * tanh(over / k)`) past either edge.
 */
export function clampDragLeft(rawLeft: number, min: number, max: number, limit = EDGE_RUBBER_BAND_PX): number {
  if (rawLeft < min) return min + rubberBand(rawLeft - min, limit);
  if (rawLeft > max) return max + rubberBand(rawLeft - max, limit);
  return rawLeft;
}

/** Projects the thumb center forward by `coastSeconds` at `velocityPxPerSec`. */
export function projectCoastCenter(thumbLeft: number, thumbWidth: number, velocityPxPerSec: number, coastSeconds = RELEASE_COAST_SECONDS): number {
  return thumbLeft + thumbWidth / 2 + velocityPxPerSec * coastSeconds;
}

/** Index of the pill whose horizontal midpoint is closest to `contentX`, or -1 when empty. */
export function nearestPillIndex(items: readonly PillMeasure[], contentX: number): number {
  let best = -1;
  let bestDist = Infinity;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    const dist = Math.abs(item.left + item.width / 2 - contentX);
    if (dist < bestDist) {
      bestDist = dist;
      best = i;
    }
  }
  return best;
}

export interface TrackOverflowState {
  overflowing: boolean;
  atStart: boolean;
  atEnd: boolean;
  maxScroll: number;
}

/**
 * Content-based horizontal overflow detection: uses the actual right edge of the
 * last item plus right padding so subpixel rounding or absolute thumbs never
 * trigger a phantom right-edge fade.
 */
export function computeContentOverflow(lastItemRight: number | null, padRight: number, clientWidth: number, scrollLeft: number, fallbackScrollWidth: number): TrackOverflowState {
  const contentWidth = lastItemRight !== null ? lastItemRight + padRight : fallbackScrollWidth;
  const maxScroll = Math.max(0, contentWidth - clientWidth);
  const overflowing = maxScroll > 4;
  return {
    overflowing,
    atStart: !overflowing || scrollLeft <= 1,
    atEnd: !overflowing || scrollLeft >= maxScroll - 2,
    maxScroll,
  };
}

/**
 * Direction a tab panel should enter from when switching from `previous` to
 * `next` within `order`: 1 (from right), -1 (from left), or 0 (cross-fade).
 */
export function panelDirection(order: readonly string[] | null | undefined, previous: string, next: string): -1 | 0 | 1 {
  if (!order || previous === next) return 0;
  const from = order.indexOf(previous);
  const to = order.indexOf(next);
  if (from < 0 || to < 0 || from === to) return 0;
  return to > from ? 1 : -1;
}
