import { Award, Target } from 'lucide-react';
import type { Locale, SkillMapSnapshot } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface SkillProgressCardProps {
  snapshot: SkillMapSnapshot;
  locale: Locale;
}

export function SkillProgressCard({ snapshot, locale }: SkillProgressCardProps) {
  const t = MESSAGES[locale];
  const overall = Math.min(100, Math.max(0, Math.round(snapshot.overallPercent)));

  return (
    <div className="my-3.5 w-full max-w-full overflow-hidden @container rounded-2xl border border-[var(--hairline)] bg-[var(--bg-pane)] p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[var(--hairline)] pb-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Award className="h-4 w-4 shrink-0 text-[var(--accent-ink)]" />
          <span className="min-w-0 break-words text-[13px] font-semibold leading-snug text-[var(--ink-primary)]">
            {snapshot.topic}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[var(--bg-surface-active)] sm:w-24">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                overall >= 80 ? 'bg-[var(--status-ok)]' : 'bg-[var(--accent)]'
              }`}
              style={{ width: `${overall}%` }}
            />
          </div>
          <span className="w-9 text-right tabular-nums-mono text-xs font-semibold text-[var(--ink-primary)]">
            {overall}%
          </span>
        </div>
      </div>

      <div className="mt-2.5 space-y-1.5">
        {snapshot.skills.map((skill, idx) => {
          const maxLevel = Math.min(10, Math.max(1, skill.maxLevel));
          const level = Math.min(maxLevel, Math.max(0, skill.level));
          const isHigh = level >= Math.max(4, maxLevel - 1);

          return (
            <div
              key={`${skill.name}-${idx}`}
              className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2 text-xs ${
                skill.isFocus
                  ? 'bg-[var(--accent-soft)] ring-1 ring-inset ring-[var(--accent)]/35'
                  : 'bg-[var(--bg-canvas)]/65'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  <span className="break-words font-medium leading-snug text-[var(--ink-primary)]">
                    {skill.name}
                  </span>
                  {skill.isFocus && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[var(--accent)]/20 px-1.5 py-0.5 text-[11px] font-semibold text-[var(--accent-ink)]">
                      <Target className="h-2.5 w-2.5" />
                      {t.skillMapFocus}
                    </span>
                  )}
                </div>
                {skill.note && (
                  <div className="mt-0.5 break-words text-[11.5px] leading-relaxed text-[var(--ink-muted)]">
                    {skill.note}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <div
                  className="flex items-center gap-1"
                  aria-label={`${level}/${maxLevel}`}
                >
                  {Array.from({ length: maxLevel }).map((_, i) => (
                    <span
                      key={i}
                      className={`h-2 w-2.5 rounded-[2px] ${
                        i < level
                          ? isHigh
                            ? 'bg-[var(--status-ok)]'
                            : 'bg-[var(--accent)]'
                          : 'bg-[var(--bg-surface-active)]'
                      }`}
                    />
                  ))}
                </div>
                <span className="w-7 text-right tabular-nums-mono text-xs font-medium text-[var(--ink-secondary)]">
                  {level}/{maxLevel}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
