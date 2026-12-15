export type StreamUnit = 'letter' | 'word' | 'phrase';

/**
 * Chosen streaming text constants for Socratic Lab:
 * Single clean "Blur in" transition with 0.4s paced buffer.
 * - Prose uses 'word' (CJK reveals per character + closing punctuation)
 * - Code, thinking trace, and tool output use 'letter'
 */
export const BLUR_IN_CONFIG = {
  durationMs: 400,
  blurPx: 1.5,
  speedCharsPerSec: 110,
} as const;

export const SURFACE_UNITS = {
  tutorProse: 'word' as StreamUnit,
  codeBlock: 'letter' as StreamUnit,
  thinking: 'letter' as StreamUnit,
  toolOutput: 'letter' as StreamUnit,
} as const;
