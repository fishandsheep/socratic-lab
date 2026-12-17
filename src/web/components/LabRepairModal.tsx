import { useEffect } from 'react';
import { AlertTriangle, DatabaseBackup, X } from 'lucide-react';
import type {
  LabRepairResponse,
  LabSetupResult,
  Locale,
} from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface LabRepairModalProps {
  locale: Locale;
  repair: LabRepairResponse;
  failed: LabSetupResult;
  onResetDisk: () => void;
  onClose: () => void;
}

export function LabRepairModal({
  locale,
  repair,
  failed,
  onResetDisk,
  onClose,
}: LabRepairModalProps) {
  const t = MESSAGES[locale];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const rawDetails = [
    failed.plan.packages.length > 0
      ? `packages: ${failed.plan.packages.join(', ')}`
      : null,
    failed.exitCode !== undefined ? `exitCode: ${failed.exitCode}` : null,
    failed.stderr ? `stderr:\n${failed.stderr}` : null,
    failed.stdout ? `stdout:\n${failed.stdout}` : null,
    !failed.stderr && !failed.stdout && failed.error ? `error: ${failed.error}` : null,
    failed.diskFree ? `df -h:\n${failed.diskFree}` : null,
  ]
    .filter(Boolean)
    .join('\n\n');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="lab-repair-modal-title"
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="ui-modal-card w-full max-w-lg rounded-2xl bg-[var(--bg-elevated)] p-5 shadow-2xl ring-1 ring-[var(--hairline-strong)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-warn-bg)] text-[var(--status-warn-ink)]">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="lab-repair-modal-title"
                className="text-sm font-semibold text-[var(--ink-primary)]"
              >
                {t.labRepairModalTitle}
              </h3>
              {failed.plan.packages.length > 0 && (
                <div className="mt-1 font-mono text-xs text-[var(--ink-muted)]">
                  apk add {failed.plan.packages.join(' ')}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-press rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
            aria-label={t.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 text-xs">
          <div className="rounded-xl bg-[var(--bg-surface)] p-3.5">
            <div className="mb-1 text-xs font-semibold text-[var(--ink-primary)]">
              {t.labRepairDiagnosisLabel}
            </div>
            <p className="leading-relaxed text-[var(--ink-secondary)]">{repair.diagnosis}</p>
          </div>

          <div className="rounded-xl bg-[var(--status-warn-bg)] p-3.5">
            <div className="mb-1 text-xs font-semibold text-[var(--status-warn-ink)]">
              {t.labRepairImpactLabel}
            </div>
            <p className="leading-relaxed text-[var(--ink-primary)]">{repair.impact}</p>
          </div>

          {repair.suggestion && (
            <div className="rounded-xl bg-[var(--status-ok-bg)] p-3.5">
              <div className="mb-1 text-xs font-semibold text-[var(--status-ok-ink)]">
                {t.labRepairSuggestionLabel}
              </div>
              <p className="leading-relaxed text-[var(--ink-primary)]">{repair.suggestion}</p>
            </div>
          )}

          {rawDetails && (
            <details className="rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5">
              <summary className="cursor-pointer text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]">
                {t.labRepairRawLogLabel}
              </summary>
              <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-[var(--bg-code)] p-2.5 font-mono text-xs leading-relaxed text-[var(--ink-secondary)]">
                {rawDetails}
              </pre>
            </details>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              onResetDisk();
              onClose();
            }}
            className="ui-press inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
          >
            <DatabaseBackup className="h-3.5 w-3.5 text-[var(--status-warn-ink)]" />
            {t.labRepairResetDiskBtn}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="ui-press rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)]"
          >
            {t.labRepairDismissBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
