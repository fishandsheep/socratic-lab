import { Check, Compass, Gauge, Layers, Sparkles } from 'lucide-react';
import type { LearningDepth, Locale } from '../../shared/types.js';
import { parseDepthPickerSpec } from '../../shared/socratic.js';
import { MESSAGES } from '../i18n.js';

interface DepthPickerCardProps {
  raw: string;
  locale: Locale;
  defaultDepth: LearningDepth;
  activeDepth?: LearningDepth;
  interactive?: boolean;
  disabled?: boolean;
  onSelectDepth?: (depth: LearningDepth) => void;
}

const DEPTH_ICONS: Record<LearningDepth, typeof Sparkles> = {
  shallow: Sparkles,
  medium: Compass,
  deep: Layers,
};

export function DepthPickerCard({
  raw,
  locale,
  defaultDepth,
  activeDepth,
  interactive = false,
  disabled = false,
  onSelectDepth,
}: DepthPickerCardProps) {
  const t = MESSAGES[locale];
  const spec = parseDepthPickerSpec(raw, locale, defaultDepth);
  if (!spec) return null;

  const canClick = Boolean(interactive && onSelectDepth && !disabled);

  return (
    <div className="my-3.5 @container rounded-2xl border border-[var(--hairline)] bg-[var(--bg-pane)] p-4 shadow-sm">
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
            <Gauge className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
            <span>{t.depthPickerTitle}</span>
            {spec.concept && (
              <span className="truncate font-normal text-[var(--ink-muted)]">
                · {spec.concept}
              </span>
            )}
          </div>
          {canClick && (
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {t.depthPickerSubtitle}
            </p>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2 @min-[510px]:grid-cols-3">
        {spec.options.map((opt) => {
          const Icon = DEPTH_ICONS[opt.id];
          const isDefault = opt.id === spec.defaultDepth;
          const isSelected = !interactive && activeDepth === opt.id;

          return (
            <button
              key={opt.id}
              type="button"
              disabled={!canClick}
              onClick={() => {
                if (canClick) onSelectDepth?.(opt.id);
              }}
              className={`ui-press flex flex-col justify-between rounded-xl border p-3 text-left transition-colors ${
                isSelected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink-primary)]'
                  : canClick
                    ? isDefault
                      ? 'border-[var(--accent)]/55 bg-[var(--bg-canvas)]/80 hover:border-[var(--accent)] hover:bg-[var(--bg-surface-hover)]'
                      : 'border-[var(--hairline)] bg-[var(--bg-canvas)]/65 hover:border-[var(--hairline-strong)] hover:bg-[var(--bg-surface-hover)]'
                    : 'cursor-default border-[var(--hairline)] bg-[var(--bg-canvas)]/45 opacity-70'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--ink-primary)]">
                    <Icon className="h-3.5 w-3.5 text-[var(--accent-ink)]" />
                    <span>{opt.label}</span>
                  </span>
                  {isSelected ? (
                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[var(--accent)] px-1.5 py-0.5 text-xs font-semibold text-[var(--accent-on-solid)]">
                      <Check className="h-2.5 w-2.5" />
                      {t.depthPickerSelectedBadge}
                    </span>
                  ) : isDefault ? (
                    <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 text-xs font-semibold text-[var(--accent-ink)]">
                      {t.depthPickerDefaultBadge}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 tabular-nums-mono text-xs font-medium text-[var(--accent-ink)]">
                  {opt.rounds}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {opt.focus}
                </p>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
