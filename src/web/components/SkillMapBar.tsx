import { useState } from 'react';
import { Award, ChevronDown, ChevronRight, RefreshCw, Target } from 'lucide-react';
import type { Locale, SkillMapSnapshot } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface SkillMapBarProps {
  locale: Locale;
  skillMap: SkillMapSnapshot;
  disabled?: boolean;
  onRefresh: () => void;
}

export function SkillMapBar({ locale, skillMap, disabled, onRefresh }: SkillMapBarProps) {
  const t = MESSAGES[locale];
  const [expanded, setExpanded] = useState(false);

  const focusSkill = skillMap.skills.find((s) => s.isFocus);

  return (
    <div className="@container border-b border-[var(--hairline)] bg-[var(--bg-pane)] px-4 py-2.5">
      <div className="mx-auto max-w-[740px]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--ink-muted)]" />
            )}
            <Award className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
            <span className="truncate text-xs font-medium text-[var(--ink-primary)]">
              {t.skillMapTitle}: {skillMap.topic}
            </span>
            {focusSkill && (
              <span className="hidden items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-xs font-medium text-[var(--accent-ink)] @min-[520px]:inline-flex">
                <Target className="h-3 w-3" />
                <span className="max-w-36 truncate">{focusSkill.name}</span>
              </span>
            )}
          </button>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2">
              <div className="h-1.5 w-14 @min-[440px]:w-24 overflow-hidden rounded-full bg-[var(--bg-surface-active)]">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, skillMap.overallPercent))}%` }}
                />
              </div>
              <span className="tabular-nums-mono text-xs font-medium text-[var(--ink-primary)]">
                {skillMap.overallPercent}%
              </span>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={onRefresh}
              title={t.skillMapRefresh}
              aria-label={t.skillMapRefresh}
              className="ui-press rounded-lg p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] disabled:opacity-40"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {expanded && (
          <div className="mt-2.5 grid max-h-[28dvh] grid-cols-1 overflow-y-auto overscroll-contain gap-2 border-t border-[var(--hairline)] pt-2.5 @min-[440px]:grid-cols-2">
            {skillMap.skills.map((skill, idx) => (
              <div
                key={`${skill.name}-${idx}`}
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ${
                  skill.isFocus
                    ? 'bg-[var(--accent-soft)]'
                    : 'bg-[var(--bg-surface)]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium text-[var(--ink-primary)]">
                      {skill.name}
                    </span>
                    {skill.isFocus && (
                      <span className="shrink-0 rounded bg-[var(--accent)]/20 px-1.5 py-0.5 text-xs font-semibold text-[var(--accent-ink)]">
                        {t.skillMapFocus}
                      </span>
                    )}
                  </div>
                  {skill.note && (
                    <div className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
                      {skill.note}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <div className="flex gap-1">
                    {Array.from({ length: skill.maxLevel }).map((_, i) => (
                      <span
                        key={i}
                        className={`h-2 w-2 rounded-xs ${
                          i < skill.level
                            ? skill.level >= 4
                              ? 'bg-[var(--status-ok)]'
                              : 'bg-[var(--accent)]'
                            : 'bg-[var(--bg-surface-active)]'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="w-8 text-right tabular-nums-mono text-xs text-[var(--ink-secondary)]">
                    {skill.level}/{skill.maxLevel}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
