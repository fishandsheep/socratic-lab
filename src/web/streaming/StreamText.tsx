import { useEffect, useRef } from 'react';
import { BLUR_IN_CONFIG, type StreamUnit } from './config.js';
import { easeOut, prefersReducedMotion, subscribeFrame } from './rafHub.js';
import { PacedBuffer, segmentUnits } from './units.js';

interface ActiveSpanItem {
  key: number; // global char offset in the answer
  charIndex: number; // local code-point index
  text: string;
  birthMs: number;
  span: HTMLSpanElement;
}

export interface StreamTextProps {
  text: string;
  /** True when the upstream stream has completed. */
  isDone: boolean;
  /** Reveal unit ('word' for prose, 'letter' for code/logs). */
  unit: StreamUnit;
  /**
   * When true, `text` is ALREADY paced by a parent buffer (e.g. StreamingMarkdown),
   * so StreamText only animates newly arriving units without double-buffering.
   */
  externallyPaced?: boolean;
  /** Stable character offset within the overall answer for birth-time keying. */
  baseOffset?: number;
  /** Optional shared birth-time registry across re-mounts of the same message. */
  birthMap?: Map<number, number>;
  /** Changing this key resets birth times and starts fresh. */
  replayKey?: number | string;
  /** Fired once the buffer and all unit animations have completely settled. */
  onSettled?: () => void;
  className?: string;
}

/**
 * Lightweight zero-React-re-render-per-frame streaming text renderer ("Blur in").
 * - Opacity eases out 0 -> 1 over 400ms
 * - 1.5px (0.09em) blur clears within the first 60% of duration, then filter drops immediately
 * - Active words stay nowrap so lines never jitter; settled prefix collapses into one plain Text node
 * - Respects prefers-reduced-motion (150ms fade, zero blur)
 */
export function StreamText({
  text,
  isDone,
  unit,
  externallyPaced = false,
  baseOffset = 0,
  birthMap,
  replayKey = 0,
  onSettled,
  className,
}: StreamTextProps) {
  const hostRef = useRef<HTMLSpanElement | null>(null);

  const propsRef = useRef({
    text,
    isDone,
    unit,
    externallyPaced,
    baseOffset,
    onSettled,
  });
  propsRef.current = {
    text,
    isDone,
    unit,
    externallyPaced,
    baseOffset,
    onSettled,
  };

  const localBirthMapRef = useRef<Map<number, number>>(new Map());
  const effectiveBirthMap = birthMap ?? localBirthMapRef.current;

  const engineRef = useRef<{
    buffer: PacedBuffer;
    settledNode: Text | null;
    settledCharCount: number;
    activeItems: Map<number, ActiveSpanItem>;
    settledNotified: boolean;
    unsub: (() => void) | null;
    ensureRunning: () => void;
  } | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    if (!birthMap) {
      localBirthMapRef.current.clear();
    }

    const buffer = new PacedBuffer(
      propsRef.current.unit,
      BLUR_IN_CONFIG.speedCharsPerSec,
    );
    host.textContent = '';
    const settledNode = document.createTextNode('');
    host.appendChild(settledNode);

    const activeItems = new Map<number, ActiveSpanItem>();

    const stepFrame = (nowMs: number, dtSec: number) => {
      const p = propsRef.current;
      const reduced = prefersReducedMotion();

      buffer.configure(p.unit, BLUR_IN_CONFIG.speedCharsPerSec);
      buffer.update(p.text, p.isDone);

      let revealedText: string;
      let bufferSettled: boolean;

      if (p.externallyPaced) {
        revealedText = p.text;
        bufferSettled = p.isDone;
      } else {
        const stepped = buffer.step(dtSec, 0);
        revealedText = stepped.revealedText;
        bufferSettled = stepped.settled;
      }

      const units = segmentUnits(revealedText, p.unit, true);
      const durationMs = reduced ? 150 : BLUR_IN_CONFIG.durationMs;

      for (const u of units) {
        const key = p.baseOffset + u.start;
        if (!effectiveBirthMap.has(key)) {
          effectiveBirthMap.set(key, nowMs);
        }
      }

      // Collapse contiguous settled prefix into a single plain DOM Text node
      let prefixEnd = 0;
      for (const u of units) {
        if (u.start !== prefixEnd) break;
        const key = p.baseOffset + u.start;
        const birthMs = effectiveBirthMap.get(key) ?? nowMs;
        if (nowMs - birthMs >= durationMs) {
          prefixEnd = u.end;
        } else {
          break;
        }
      }

      if (prefixEnd > engine.settledCharCount) {
        for (const [k, item] of activeItems) {
          if (item.charIndex < prefixEnd) {
            item.span.remove();
            activeItems.delete(k);
          }
        }
        engine.settledCharCount = prefixEnd;
        if (engine.settledNode) {
          engine.settledNode.data = Array.from(revealedText)
            .slice(0, prefixEnd)
            .join('');
        }
      } else if (prefixEnd < engine.settledCharCount) {
        engine.settledCharCount = prefixEnd;
        if (engine.settledNode) {
          engine.settledNode.data = Array.from(revealedText)
            .slice(0, prefixEnd)
            .join('');
        }
      }

      const activeUnits = units.filter((u) => u.start >= engine.settledCharCount);
      const wantedKeys = new Set<number>();

      let lastInsertedNode: Node = engine.settledNode!;
      for (const u of activeUnits) {
        const key = p.baseOffset + u.start;
        wantedKeys.add(key);

        let item = activeItems.get(key);
        if (!item) {
          const span = document.createElement('span');
          span.textContent = u.text;
          item = {
            key,
            charIndex: u.start,
            text: u.text,
            birthMs: effectiveBirthMap.get(key) ?? nowMs,
            span,
          };
          activeItems.set(key, item);
          host.insertBefore(span, lastInsertedNode.nextSibling);
        } else if (item.text !== u.text) {
          item.text = u.text;
          item.span.textContent = u.text;
        }
        lastInsertedNode = item.span;
      }

      for (const [k, item] of activeItems) {
        if (!wantedKeys.has(k)) {
          item.span.remove();
          activeItems.delete(k);
        }
      }

      for (const u of activeUnits) {
        const key = p.baseOffset + u.start;
        const item = activeItems.get(key);
        if (!item) continue;
        const span = item.span;
        const ageMs = Math.max(0, nowMs - item.birthMs);

        if (reduced) {
          const t = Math.min(1, ageMs / 150);
          span.style.opacity = t.toFixed(3);
          span.style.filter = '';
        } else {
          const progress = Math.min(1, ageMs / durationMs);
          const eased = easeOut(progress);
          span.style.opacity = eased.toFixed(3);
          if (progress < 0.6) {
            const blurProgress = easeOut(progress / 0.6);
            const blurEm = ((BLUR_IN_CONFIG.blurPx / 16) * (1 - blurProgress)).toFixed(4);
            span.style.filter = `blur(${blurEm}em)`;
          } else {
            span.style.filter = '';
          }
          if (p.unit === 'word' && !u.text.includes('\n')) {
            span.style.whiteSpace = 'nowrap';
          }
        }
      }

      if (bufferSettled && activeItems.size === 0) {
        if (engine.unsub) {
          engine.unsub();
          engine.unsub = null;
        }
        if (!engine.settledNotified) {
          engine.settledNotified = true;
          p.onSettled?.();
        }
      }
    };

    const ensureRunning = () => {
      if (!engine.unsub) {
        engine.unsub = subscribeFrame(stepFrame);
      }
    };

    const engine = {
      buffer,
      settledNode,
      settledCharCount: 0,
      activeItems,
      settledNotified: false,
      unsub: null as (() => void) | null,
      ensureRunning,
    };

    engineRef.current = engine;
    stepFrame(performance.now(), 0);
    if (!engine.settledNotified) {
      ensureRunning();
    }

    return () => {
      engine.unsub?.();
      engine.unsub = null;
      activeItems.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayKey, unit]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (!isDone || engine.settledCharCount < Array.from(text).length) {
      engine.settledNotified = false;
    }
    engine.ensureRunning();
  }, [text, isDone]);

  return (
    <span className={className}>
      <span ref={hostRef} />
    </span>
  );
}
