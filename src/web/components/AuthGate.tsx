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
    <div className="flex h-full w-full items-center justify-center bg-zinc-950 p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 shadow-2xl backdrop-blur">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-zinc-100">{t.authTitle}</h1>
              <p className="text-xs text-zinc-400">{t.authSubtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleLocale}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
          >
            <Languages className="h-3.5 w-3.5" />
            {locale === 'zh' ? 'EN' : '中文'}
          </button>
        </div>

        <div className="mb-5 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs leading-relaxed text-zinc-400">
          <div className="mb-1 flex items-center gap-1.5 font-medium text-emerald-400">
            <ShieldCheck className="h-3.5 w-3.5" />
            {t.authProtectedTitle}
          </div>
          {note}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="access-token"
              className="mb-1.5 block text-xs font-medium text-zinc-300"
            >
              {t.authTokenLabel}
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                id="access-token"
                type="password"
                autoComplete="current-password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t.authTokenPlaceholder}
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 py-2.5 pr-3 pl-9 text-sm text-zinc-100 placeholder-zinc-500 outline-none focus:border-amber-500/70 focus:ring-2 focus:ring-amber-500/20"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !token.trim()}
            className="w-full rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {submitting ? t.authVerifying : t.authUnlock}
          </button>
        </form>
      </div>
    </div>
  );
}
