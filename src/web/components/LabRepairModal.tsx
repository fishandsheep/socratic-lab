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
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-zinc-800 bg-zinc-950/95 p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <AlertTriangle className="h-4 w-4" />
            </div>
            <div>
              <h3
                id="lab-repair-modal-title"
                className="text-sm font-semibold text-zinc-100"
              >
                {t.labRepairModalTitle}
              </h3>
              {failed.plan.packages.length > 0 && (
                <div className="mt-1 font-mono text-[11px] text-zinc-500">
                  apk add {failed.plan.packages.join(' ')}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
            aria-label={t.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-3 text-xs">
          <div className="rounded-xl border border-zinc-800/90 bg-zinc-900/60 p-3">
            <div className="mb-1 text-[11px] font-semibold text-zinc-300">
              {t.labRepairDiagnosisLabel}
            </div>
            <p className="leading-relaxed text-zinc-300">{repair.diagnosis}</p>
          </div>

          <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 p-3">
            <div className="mb-1 text-[11px] font-semibold text-amber-300">
              {t.labRepairImpactLabel}
            </div>
            <p className="leading-relaxed text-amber-100/90">{repair.impact}</p>
          </div>

          {repair.suggestion && (
            <div className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3">
              <div className="mb-1 text-[11px] font-semibold text-emerald-300">
                {t.labRepairSuggestionLabel}
              </div>
              <p className="leading-relaxed text-zinc-300">{repair.suggestion}</p>
            </div>
          )}

          {rawDetails && (
            <details className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 px-3 py-2">
              <summary className="cursor-pointer text-[11px] font-medium text-zinc-400 hover:text-zinc-200">
                {t.labRepairRawLogLabel}
              </summary>
              <pre className="mt-2 max-h-36 overflow-auto whitespace-pre-wrap rounded-lg bg-zinc-950 p-2 font-mono text-[10px] text-zinc-400">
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
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:bg-zinc-800"
          >
            <DatabaseBackup className="h-3.5 w-3.5 text-amber-400" />
            {t.labRepairResetDiskBtn}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            {t.labRepairDismissBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
