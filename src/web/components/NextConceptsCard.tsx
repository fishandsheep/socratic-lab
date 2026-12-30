import { ArrowUpRight, Compass } from 'lucide-react';
import type { Locale, NextConceptItem } from '../../shared/types.js';
import { parseNextConceptsSpec } from '../../shared/socratic.js';
import { MESSAGES } from '../i18n.js';

interface NextConceptsCardProps {
  raw: string;
  locale: Locale;
  disabled?: boolean;
  onStartConcept?: (concept: NextConceptItem) => void;
}

export function NextConceptsCard({
  raw,
  locale,
  disabled = false,
  onStartConcept,
}: NextConceptsCardProps) {
  const t = MESSAGES[locale];
  const spec = parseNextConceptsSpec(raw, locale);
  if (!spec) return null;

  return (
    <div className="my-3.5 @container rounded-2xl border border-[var(--hairline)] bg-[var(--bg-pane)] p-4 shadow-sm">
      <div className="mb-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-primary)]">
          <Compass className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
          <span>{t.nextConceptsTitle}</span>
        </div>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {spec.summary || t.nextConceptsSubtitle}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2 @min-[380px]:grid-cols-2">
        {spec.concepts.map((concept, idx) => (
          <button
            key={`${concept.title}-${idx}`}
            type="button"
            disabled={disabled || !onStartConcept}
            onClick={() => onStartConcept?.(concept)}
            className="ui-press group flex flex-col justify-between rounded-xl border border-[var(--hairline)] bg-[var(--bg-canvas)]/75 p-3 text-left transition-colors hover:border-[var(--accent)]/60 hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-xs font-medium text-[var(--accent-ink)]">
                  {concept.tag}
                </span>
                <span className="inline-flex items-center gap-0.5 text-xs font-medium text-[var(--ink-muted)] transition-colors group-hover:text-[var(--accent-ink)]">
                  <span>{t.nextConceptsStartBtn}</span>
                  <ArrowUpRight className="h-3 w-3" />
                </span>
              </div>
              <div className="mt-1.5 text-[13.5px] font-semibold leading-snug text-[var(--ink-primary)]">
                {concept.title}
              </div>
              {concept.reason && (
                <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {concept.reason}
                </p>
              )}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
