import type { VisualTone } from '../../../shared/visual.js';

export interface VisualTonePalette {
  fill: string;
  stroke: string;
  accent: string;
  text: string;
  badgeBg: string;
  badgeText: string;
  groupBg: string;
  groupStroke: string;
  pillClass: string;
}

/**
 * Semantic tone tokens mapped to CSS custom properties defined in `index.css`
 * so every SVG diagram adapts seamlessly to both dark and light (`data-theme='light'`) modes.
 */
export const VISUAL_TONES: Record<VisualTone, VisualTonePalette> = {
  neutral: {
    fill: 'var(--vis-neutral-fill)',
    stroke: 'var(--vis-neutral-stroke)',
    accent: 'var(--vis-neutral-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-neutral-badge-bg)',
    badgeText: 'var(--vis-neutral-badge-text)',
    groupBg: 'var(--vis-neutral-group-bg)',
    groupStroke: 'var(--vis-neutral-group-stroke)',
    pillClass: 'border-zinc-700/70 bg-zinc-800/70 text-zinc-200',
  },
  blue: {
    fill: 'var(--vis-blue-fill)',
    stroke: 'var(--vis-blue-stroke)',
    accent: 'var(--vis-blue-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-blue-badge-bg)',
    badgeText: 'var(--vis-blue-badge-text)',
    groupBg: 'var(--vis-blue-group-bg)',
    groupStroke: 'var(--vis-blue-group-stroke)',
    pillClass: 'border-sky-500/35 bg-sky-500/12 text-sky-300',
  },
  emerald: {
    fill: 'var(--vis-emerald-fill)',
    stroke: 'var(--vis-emerald-stroke)',
    accent: 'var(--vis-emerald-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-emerald-badge-bg)',
    badgeText: 'var(--vis-emerald-badge-text)',
    groupBg: 'var(--vis-emerald-group-bg)',
    groupStroke: 'var(--vis-emerald-group-stroke)',
    pillClass: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-300',
  },
  amber: {
    fill: 'var(--vis-amber-fill)',
    stroke: 'var(--vis-amber-stroke)',
    accent: 'var(--vis-amber-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-amber-badge-bg)',
    badgeText: 'var(--vis-amber-badge-text)',
    groupBg: 'var(--vis-amber-group-bg)',
    groupStroke: 'var(--vis-amber-group-stroke)',
    pillClass: 'border-amber-500/35 bg-amber-500/12 text-amber-300',
  },
  violet: {
    fill: 'var(--vis-violet-fill)',
    stroke: 'var(--vis-violet-stroke)',
    accent: 'var(--vis-violet-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-violet-badge-bg)',
    badgeText: 'var(--vis-violet-badge-text)',
    groupBg: 'var(--vis-violet-group-bg)',
    groupStroke: 'var(--vis-violet-group-stroke)',
    pillClass: 'border-violet-500/35 bg-violet-500/12 text-violet-300',
  },
  rose: {
    fill: 'var(--vis-rose-fill)',
    stroke: 'var(--vis-rose-stroke)',
    accent: 'var(--vis-rose-accent)',
    text: 'var(--vis-text)',
    badgeBg: 'var(--vis-rose-badge-bg)',
    badgeText: 'var(--vis-rose-badge-text)',
    groupBg: 'var(--vis-rose-group-bg)',
    groupStroke: 'var(--vis-rose-group-stroke)',
    pillClass: 'border-red-500/35 bg-red-500/12 text-red-300',
  },
};

export const SERIES_TONE_CYCLE: VisualTone[] = [
  'blue',
  'emerald',
  'amber',
  'violet',
  'rose',
  'neutral',
];

export function getTonePalette(tone?: VisualTone): VisualTonePalette {
  return VISUAL_TONES[tone ?? 'neutral'] ?? VISUAL_TONES.neutral;
}
