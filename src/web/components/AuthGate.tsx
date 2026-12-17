import { useState, type FormEvent } from 'react';
import { Lock, ShieldCheck, KeyRound, Languages } from 'lucide-react';
import type { Locale } from '../../shared/types.js';
import { api } from '../api.js';
import { MESSAGES } from '../i18n.js';

interface AuthGateProps {
  note: string;
  locale: Locale;
  onToggleLocale: () => void;
  onAuthenticated: () => void;
}

export function AuthGate({ note, locale, onToggleLocale, onAuthenticated }: AuthGateProps) {
  const t = MESSAGES[locale];
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.login(token.trim());
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex h-full w-full items-center justify-center bg-[var(--bg-canvas)] p-4">
      <div className="ui-modal-card w-full max-w-md rounded-2xl bg-[var(--bg-elevated)] p-6 shadow-2xl ring-1 ring-[var(--hairline-strong)]">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
              <Lock className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-[var(--ink-primary)]">
                {t.authTitle}
              </h1>
              <p className="text-xs text-[var(--ink-muted)]">{t.authSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleLocale}
            className="ui-press inline-flex items-center gap-1 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
          >
            <Languages className="h-3.5 w-3.5" />
            {locale === 'zh' ? 'EN' : '中文'}
          </button>
        </div>

        <div className="mb-5 rounded-xl bg-[var(--bg-surface)] p-3.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
          <div className="mb-1 flex items-center gap-1.5 font-semibold text-[var(--status-ok-ink)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            {t.authProtectedTitle}
          </div>
          {note}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="access-token"
              className="mb-1.5 block text-xs font-medium text-[var(--ink-primary)]"
            >
              {t.authTokenLabel}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                id="access-token"
                type="password"
                autoComplete="current-password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t.authTokenPlaceholder}
                className="w-full rounded-xl bg-[var(--bg-surface)] py-2.5 pr-3 pl-9 text-base text-[var(--ink-primary)] outline-none ring-1 ring-transparent transition focus:ring-[var(--accent-ring)] lg:text-sm"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl bg-[var(--status-err-bg)] px-3.5 py-2 text-xs leading-relaxed text-[var(--status-err-ink)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !token.trim()}
            className="ui-press w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-sm font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? t.authVerifying : t.authUnlock}
          </button>
        </form>
      </div>
    </div>
  );
}
