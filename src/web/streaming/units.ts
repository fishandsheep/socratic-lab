import type { StreamUnit } from './config.js';

export interface TextUnit {
  start: number; // start code-point index in the text
  end: number; // exclusive code-point index
  text: string;
  complete: boolean;
}

const CJK_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;
const CLOSING_PUNCT_REGEX = /^[.,;:!?)\]\}»”’。，、；：！？）》】」』〉…·]$/;
const PHRASE_END_REGEX = /[.,;:!?，。；：！？\n]/;

export function isCjkChar(ch: string): boolean {
  return CJK_REGEX.test(ch);
}

/**
 * Splits text into whole reveal units:
 * - 'letter': one code point (grapheme-safe for surrogate pairs)
 * - 'word': up to and including trailing space for Latin text; for CJK, one char
 *   with any immediately following closing punctuation kept attached to it.
 * - 'phrase': groups units up to and including the next , . ; : ! ? (and CJK forms).
 *   When `!isDone`, an unclosed trailing phrase is marked `complete: false` so nothing
 *   of that phrase reveals until it has finished arriving.
 */
export function segmentUnits(
  text: string,
  unit: StreamUnit,
  isDone: boolean,
): TextUnit[] {
  if (!text) return [];
  const chars = Array.from(text);

  if (unit === 'letter') {
    return chars.map((ch, idx) => ({
      start: idx,
      end: idx + 1,
      text: ch,
      complete: true,
    }));
  }

  // Build word-level atoms first (also used as base for phrase grouping)
  const words: TextUnit[] = [];
  let i = 0;
  while (i < chars.length) {
    const start = i;
    const ch = chars[i];

    if (ch === '\n') {
      words.push({ start, end: i + 1, text: ch, complete: true });
      i += 1;
      continue;
    }

    if (isCjkChar(ch)) {
      i += 1;
      // Keep closing punctuation attached to the CJK character before it
      while (i < chars.length && CLOSING_PUNCT_REGEX.test(chars[i])) {
        i += 1;
      }
      words.push({
        start,
        end: i,
        text: chars.slice(start, i).join(''),
        complete: true,
      });
      continue;
    }

    if (/\s/.test(ch)) {
      while (i < chars.length && /\s/.test(chars[i]) && chars[i] !== '\n') {
        i += 1;
      }
      words.push({
        start,
        end: i,
        text: chars.slice(start, i).join(''),
        complete: true,
      });
      continue;
    }

    // Non-CJK word: consume until whitespace, newline, or CJK character
    while (
      i < chars.length &&
      !/\s/.test(chars[i]) &&
      chars[i] !== '\n' &&
      !isCjkChar(chars[i])
    ) {
      i += 1;
    }
    // Include trailing spaces on the same line so words flow naturally
    while (i < chars.length && chars[i] === ' ') {
      i += 1;
    }
    const complete = isDone || i < chars.length || /\s/.test(chars[i - 1] ?? '');
    words.push({
      start,
      end: i,
      text: chars.slice(start, i).join(''),
      complete,
    });
  }

  if (unit === 'word') {
    return words;
  }

  // 'phrase': group word atoms up to and including the next phrase delimiter
  const phrases: TextUnit[] = [];
  let pStart = 0;
  let pText = '';
  for (let w = 0; w < words.length; w++) {
    const atom = words[w];
    if (!pText) pStart = atom.start;
    pText += atom.text;

    const trimmedEnd = atom.text.replace(/[ \t]+$/g, '');
    const lastChar = trimmedEnd.slice(-1);
    const endsPhrase = Boolean(lastChar) && PHRASE_END_REGEX.test(lastChar);

    if (endsPhrase) {
      // Absorb immediately following closing quotes/brackets or spaces
      let pEnd = atom.end;
      while (
        w + 1 < words.length &&
        /^[”’"'》】」』)\]\s]+$/.test(words[w + 1].text) &&
        !words[w + 1].text.includes('\n')
      ) {
        w += 1;
        pText += words[w].text;
        pEnd = words[w].end;
      }
      phrases.push({
        start: pStart,
        end: pEnd,
        text: pText,
        complete: true,
      });
      pText = '';
    }
  }

  if (pText) {
    phrases.push({
      start: pStart,
      end: chars.length,
      text: pText,
      complete: isDone,
    });
  }

  return phrases;
}

/**
 * Backlog-adaptive stream pacing buffer (Section 2):
 *   target = max(0.4 * speed, backlog / 0.4)
 *   rate += (target - rate) * min(1, dt * 5)
 * Holds ~0.4s behind incoming text while streaming and drains remaining text within ~0.3s on end.
 */
export class PacedBuffer {
  private targetText = '';
  private isDone = false;
  private unit: StreamUnit;
  private speed: number;
  private rate: number;
  private revealedChars = 0;
  private frontChars = 0;
  private drainRate = 0;
  private drainSeconds = 0.24;
  private doneElapsedSec = 0;

  constructor(unit: StreamUnit, speed = 110) {
    this.unit = unit;
    this.speed = speed;
    this.rate = speed;
  }

  configure(unit: StreamUnit, speed: number): void {
    this.unit = unit;
    this.speed = speed;
  }

  reset(): void {
    this.targetText = '';
    this.isDone = false;
    this.rate = this.speed;
    this.revealedChars = 0;
    this.frontChars = 0;
    this.drainRate = 0;
    this.doneElapsedSec = 0;
  }

  /** Fast-forward (e.g. for already-settled text or restored snapshot prefix). */
  snapTo(text: string, done: boolean): void {
    const len = Array.from(text).length;
    this.targetText = text;
    this.isDone = done;
    this.revealedChars = len;
    this.frontChars = len;
    this.doneElapsedSec = 0;
  }

  update(text: string, done: boolean): void {
    const wasDone = this.isDone;
    this.targetText = text;
    this.isDone = done;
    if (done && !wasDone) {
      this.doneElapsedSec = 0;
      const total = Array.from(text).length;
      const remaining = Math.max(0, total - this.revealedChars);
      // Pace a single large final batch separately from an already visible stream.
      this.drainSeconds = this.unit === 'word' && this.revealedChars === 0
        ? Math.min(1.1, Math.max(0.24, remaining / 420))
        : 0.24;
      this.drainRate = Math.max(this.speed, remaining / this.drainSeconds);
    }
  }

  /**
   * Advances the pacing buffer by one frame.
   * Returns revealed whole units + current smooth front position in code points.
   */
  step(
    dtSec: number,
    frontTailChars = 0,
  ): {
    revealedUnits: TextUnit[];
    revealedText: string;
    revealedChars: number;
    frontChars: number;
    totalChars: number;
    settled: boolean;
  } {
    const units = segmentUnits(this.targetText, this.unit, this.isDone);
    const totalChars = units.length > 0 ? units[units.length - 1].end : 0;

    // Max revealable char count = end of last complete unit
    let maxCompleteChars = 0;
    for (const u of units) {
      if (u.complete) maxCompleteChars = u.end;
      else break;
    }

    const backlog = Math.max(0, maxCompleteChars - this.revealedChars);

    if (this.isDone) {
      this.doneElapsedSec += dtSec;
      const timeLeft = Math.max(0.05, this.drainSeconds + 0.04 - this.doneElapsedSec);
      const totalRemaining = Math.max(0, totalChars + frontTailChars - this.frontChars);
      const targetRate = Math.max(this.drainRate, this.speed, totalRemaining / timeLeft);
      this.rate += (targetRate - this.rate) * Math.min(1, dtSec * 14);
    } else {
      const targetRate = Math.max(0.4 * this.speed, backlog / 0.4);
      this.rate += (targetRate - this.rate) * Math.min(1, dtSec * 5);
    }

    const budgetChars = this.frontChars + this.rate * dtSec;

    if (this.revealedChars < maxCompleteChars) {
      // Reveal whole units whose end fits within budget (always allow at least 1 if enough time elapsed)
      let nextRevealed = this.revealedChars;
      for (const u of units) {
        if (!u.complete) break;
        if (u.end <= nextRevealed) continue;
        if (u.end <= budgetChars || (this.isDone && backlog <= 1)) {
          nextRevealed = u.end;
        } else {
          break;
        }
      }
      this.revealedChars = nextRevealed;
      this.frontChars = Math.min(maxCompleteChars, Math.max(this.revealedChars, budgetChars));
    } else if (this.isDone) {
      // Advance front past the final character until front-based effects completely clear
      const clearTarget = totalChars + frontTailChars + 1;
      const clearSpeed = Math.max(this.rate, this.speed, (frontTailChars + 2) / 0.14);
      this.frontChars = Math.min(clearTarget, this.frontChars + clearSpeed * dtSec);
    }

    const revealedUnits: TextUnit[] = [];
    for (const u of units) {
      if (u.end <= this.revealedChars) {
        revealedUnits.push(u);
      } else {
        break;
      }
    }

    const revealedText = revealedUnits.map((u) => u.text).join('');
    const settled =
      this.isDone &&
      this.revealedChars >= totalChars &&
      this.frontChars >= totalChars + frontTailChars;

    return {
      revealedUnits,
      revealedText,
      revealedChars: this.revealedChars,
      frontChars: this.frontChars,
      totalChars,
      settled,
    };
  }
}
