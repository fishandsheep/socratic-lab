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
    <div className="border-b border-zinc-800/80 bg-zinc-900/45 px-4 py-2">
      <div className="mx-auto max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="flex min-w-0 flex-1 items-center gap-2 text-left"
          >
            {expanded ? (
              <ChevronDown className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
            )}
            <Award className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate text-xs font-medium text-zinc-200">
              {t.skillMapTitle}: {skillMap.topic}
            </span>
            {focusSkill && (
              <span className="hidden items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300 sm:inline-flex">
                <Target className="h-2.5 w-2.5" />
                {focusSkill.name}
              </span>
            )}
          </button>

          <div className="flex items-center gap-2.5">
            <div className="flex items-center gap-2">
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-400 transition-all duration-300"
                  style={{ width: `${Math.min(100, Math.max(0, skillMap.overallPercent))}%` }}
                />
              </div>
              <span className="font-mono text-[11px] font-semibold text-emerald-300">
                {skillMap.overallPercent}%
              </span>
            </div>

            <button
              type="button"
              disabled={disabled}
              onClick={onRefresh}
              title={t.skillMapRefresh}
              className="rounded-md p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-40"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          </div>
        </div>

        {expanded && (
          <div className="mt-2.5 grid grid-cols-1 gap-1.5 border-t border-zinc-800/80 pt-2.5 sm:grid-cols-2">
            {skillMap.skills.map((skill, idx) => (
              <div
                key={`${skill.name}-${idx}`}
                className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  skill.isFocus
                    ? 'border-amber-500/35 bg-amber-500/10'
                    : 'border-zinc-800/80 bg-zinc-950/60'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium text-zinc-200">{skill.name}</span>
                    {skill.isFocus && (
                      <span className="shrink-0 rounded bg-amber-500/20 px-1 text-[9px] font-semibold text-amber-300">
                        {t.skillMapFocus}
                      </span>
                    )}
                  </div>
                  {skill.note && (
                    <div className="truncate text-[10px] text-zinc-500">{skill.note}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <div className="flex gap-0.5">
                    {Array.from({ length: skill.maxLevel }).map((_, i) => (
                      <span
                        key={i}
                        className={`h-2 w-2 rounded-xs ${
                          i < skill.level
                            ? skill.level >= 4
                              ? 'bg-emerald-400'
                              : 'bg-amber-400'
                            : 'bg-zinc-800'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="w-7 text-right font-mono text-[10px] text-zinc-400">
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
