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
    <div className="my-3 rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 shadow-lg">
      <div className="mb-2 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2 text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            {t.permissionRequired}
          </span>
        </div>
        <span className="rounded-md bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-400">
          {approval.agentId}
        </span>
      </div>

      <p className="text-sm font-medium text-zinc-100">{approval.title}</p>
      {approval.description && (
        <p className="mt-1 text-xs text-zinc-400">{approval.description}</p>
      )}

      {approval.command && (
        <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-xs text-amber-200">
          <Terminal className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
          <code className="break-all">{approval.command}</code>
        </div>
      )}

      {!approval.command && approval.rawInput !== undefined && (
        <pre className="mt-2.5 max-h-40 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-2.5 font-mono text-[11px] text-zinc-300">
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
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                isDeny
                  ? 'border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20'
                  : isAlways
                    ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                    : 'bg-amber-500 text-zinc-950 hover:bg-amber-400'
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
