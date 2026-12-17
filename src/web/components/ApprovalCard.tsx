import { useState } from 'react';
import { ShieldAlert, Terminal, Check, X } from 'lucide-react';
import type { ApprovalRequest, Locale } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface ApprovalCardProps {
  locale: Locale;
  approval: ApprovalRequest;
  onDecision: (approvalId: string, optionId: string) => Promise<void>;
}

export function ApprovalCard({ locale, approval, onDecision }: ApprovalCardProps) {
  const t = MESSAGES[locale];
  const [submitting, setSubmitting] = useState<string | null>(null);

  async function handleChoose(optionId: string) {
    setSubmitting(optionId);
    try {
      await onDecision(approval.approvalId, optionId);
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="my-3 rounded-2xl bg-[var(--status-warn-bg)] p-4">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-[var(--status-warn-ink)]">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            {t.permissionRequired}
          </span>
        </div>
        <span className="rounded-md bg-[var(--bg-canvas)]/70 px-2 py-0.5 tabular-nums-mono text-xs text-[var(--ink-secondary)]">
          {approval.agentId}
        </span>
      </div>

      <p className="text-sm font-semibold text-[var(--ink-primary)]">{approval.title}</p>
      {approval.description && (
        <p className="mt-1 text-xs leading-relaxed text-[var(--ink-secondary)]">
          {approval.description}
        </p>
      )}

      {approval.command && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[var(--bg-code)] p-3 font-mono text-xs leading-relaxed text-[var(--ink-primary)]">
          <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
          <code className="break-all">{approval.command}</code>
        </div>
      )}

      {!approval.command && approval.rawInput !== undefined && (
        <pre className="mt-2.5 max-h-40 overflow-auto rounded-xl bg-[var(--bg-code)] p-3 font-mono text-xs leading-relaxed text-[var(--ink-secondary)]">
          {JSON.stringify(approval.rawInput, null, 2)}
        </pre>
      )}

      <div className="mt-3.5 flex flex-wrap gap-2">
        {approval.options.map((opt) => {
          const isDeny = opt.kind === 'deny';
          const isAlways = opt.kind === 'allow_always';
          return (
            <button
              key={opt.id}
              type="button"
              disabled={submitting !== null}
              onClick={() => void handleChoose(opt.id)}
              className={`ui-press inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium disabled:opacity-50 ${
                isDeny
                  ? 'bg-[var(--status-err-bg)] text-[var(--status-err-ink)] hover:brightness-110'
                  : isAlways
                    ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok-ink)] hover:brightness-110'
                    : 'bg-[var(--accent)] font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]'
              }`}
            >
              {isDeny ? <X className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
              {submitting === opt.id ? t.sendingDecision : opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
