import { CodeBlock } from './knowns/ui/code-block.js';
import { Button } from './knowns/ui/button.js';
import { useState } from 'react';
import { ShieldAlert, Clock, Check, X } from 'lucide-react';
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

  const detail = approval.command || JSON.stringify(approval.rawInput, null, 2);

  // Knowns UI Approval Prompt with the provider's full set of decision IDs.
  return (
    <article aria-label={t.permissionRequired} className="my-3 overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-xs">
      <div className="flex items-start gap-3 px-4 pt-3.5 pb-3">
        <div className="relative grid size-9 shrink-0 place-items-center rounded-lg border border-border bg-muted">
          <ShieldAlert className="size-5" />
          <Clock aria-hidden className="absolute -right-1 -bottom-1 size-4 rounded-full bg-amber-400 p-0.5 text-amber-950" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13px] text-muted-foreground">
            <strong className="text-foreground">{approval.agentId}</strong> · {t.permissionRequired}
          </div>
          <h3 className="mt-0.5 text-[15px] font-semibold [overflow-wrap:anywhere]">{approval.title}</h3>
          {approval.description && (
            <p className="mt-1 text-[13px] leading-5 whitespace-pre-line text-muted-foreground [overflow-wrap:anywhere]">
              {approval.description}
            </p>
          )}
        </div>
      </div>
      {detail && (
        <CodeBlock code={detail} zh={locale === 'zh'} language={approval.command ? 'sh' : 'json'}
          trim={false} defaultWrap maxHeight={192} className="mx-4 mb-3" />
      )}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border bg-muted/30 px-4 py-2.5">
        {approval.options.map((opt) => {
          const isDeny = opt.kind === 'deny';
          const isAlways = opt.kind === 'allow_always';
          return (
            <Button
              key={opt.id}
              className="h-auto min-h-8 max-w-full py-1 whitespace-normal [overflow-wrap:anywhere]"
              icon={isDeny ? <X /> : <Check />}
              disabled={submitting !== null}
              loading={submitting === opt.id}
              onClick={() => void handleChoose(opt.id)}
              variant={isDeny ? 'destructive' : isAlways ? 'secondary' : 'primary'}
            >
              {submitting === opt.id ? t.sendingDecision : opt.label}
            </Button>
          );
        })}
      </div>
    </article>
  );
}
