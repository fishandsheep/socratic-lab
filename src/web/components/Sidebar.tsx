import { useState, type FormEvent } from 'react';
import {
  BookOpen,
  Check,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
  Shield,
  LogOut,
} from 'lucide-react';
import type { AgentId, Locale, SessionRecord } from '../../shared/types.js';
import { MESSAGES } from '../i18n.js';

interface SidebarProps {
  locale: Locale;
  sessions: SessionRecord[];
  activeSessionId: string | null;
  authRequired: boolean;
  onSelect: (id: string) => void;
  onCreate: () => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
  onLogout: () => void;
  onCloseMobile?: () => void;
}

const AGENT_BADGE: Record<AgentId, { label: string; cls: string }> = {
  antigravity: {
    label: 'agy',
    cls: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  },
  opencode: {
    label: 'opencode',
    cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
  },
  codex: {
    label: 'codex',
    cls: 'border-violet-500/30 bg-violet-500/10 text-violet-300',
  },
};

export function Sidebar({
  locale,
  sessions,
  activeSessionId,
  authRequired,
  onSelect,
  onCreate,
  onRename,
  onDelete,
  onLogout,
  onCloseMobile,
}: SidebarProps) {
  const t = MESSAGES[locale];
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  function formatRelativeTime(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return t.justNow;
    if (diffSec < 3600) return t.minsAgo(Math.floor(diffSec / 60));
    if (diffSec < 86400) return t.hoursAgo(Math.floor(diffSec / 3600));
    return new Date(ts).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US');
  }

  function startEdit(session: SessionRecord) {
    setConfirmDeleteId(null);
    setEditingId(session.id);
    setEditingTitle(session.title);
  }

  function submitEdit(e: FormEvent, id: string) {
    e.preventDefault();
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRename(id, trimmed);
    }
    setEditingId(null);
  }

  const filtered = sessions.filter((s) => {
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return (
      s.title.toLowerCase().includes(q) ||
      s.topic.toLowerCase().includes(q) ||
      s.agentId.toLowerCase().includes(q)
    );
  });

  return (
    <aside className="flex h-full w-full flex-col border-r border-zinc-800/90 bg-zinc-950">
      <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-400">
            <BookOpen className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-zinc-100">
              {t.appName}
            </div>
            <div className="text-[11px] text-zinc-500">{t.appSubtitle}</div>
          </div>
        </div>
        {onCloseMobile && (
          <button
            type="button"
            onClick={onCloseMobile}
            className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="space-y-2.5 p-3">
        <button
          type="button"
          onClick={onCreate}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
        >
          <Plus className="h-4 w-4" />
          {t.newSession}
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchHistory}
            className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder-zinc-500 outline-none focus:border-zinc-600"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-zinc-500">
            {sessions.length === 0 ? t.noSessionsYet : t.noMatchingSessions}
          </div>
        ) : (
          <ul className="space-y-1">
            {filtered.map((session) => {
              const active = session.id === activeSessionId;
              const badge = AGENT_BADGE[session.agentId];
              const isEditing = editingId === session.id;
              const isConfirmingDelete = confirmDeleteId === session.id;

              return (
                <li key={session.id} className="group relative">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => submitEdit(e, session.id)}
                      className="flex items-center gap-1 rounded-xl border border-amber-500/40 bg-zinc-900 p-2"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="min-w-0 flex-1 bg-transparent text-xs text-zinc-100 outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded p-1 text-emerald-400 hover:bg-zinc-800"
                        title={t.renameSession}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
                        title={t.cancel}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onSelect(session.id);
                        }}
                        className={`w-full rounded-xl px-3 py-2.5 pr-12 text-left transition ${
                          active
                            ? 'border border-zinc-700/80 bg-zinc-900 text-zinc-100 shadow-sm'
                            : 'border border-transparent text-zinc-400 hover:bg-zinc-900/50 hover:text-zinc-200'
                        }`}
                      >
                        <div className="truncate text-xs font-medium text-zinc-100">
                          {session.title}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                          <span
                            className={`rounded border px-1.5 py-0.5 font-mono leading-none ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 leading-none text-zinc-400">
                            {session.tutorMode === 'socratic' ? t.socraticMode : t.directMode}
                          </span>
                          {session.skillMap && (
                            <span className="rounded border border-amber-500/25 bg-amber-500/10 px-1 py-0.5 font-mono leading-none text-amber-300">
                              {session.skillMap.overallPercent}%
                            </span>
                          )}
                          <span className="ml-auto text-zinc-500">
                            {formatRelativeTime(session.updatedAt)}
                          </span>
                        </div>
                      </button>

                      {isConfirmingDelete ? (
                        <div className="mt-1 flex items-center justify-end gap-1 rounded-lg border border-red-500/30 bg-red-950/30 px-2 py-1 text-[10px]">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              onDelete(session.id);
                            }}
                            className="rounded bg-red-500 px-2 py-0.5 font-semibold text-white hover:bg-red-400"
                          >
                            {t.confirmDelete}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-zinc-700 px-2 py-0.5 text-zinc-300 hover:bg-zinc-800"
                          >
                            {t.cancel}
                          </button>
                        </div>
                      ) : (
                        <div className="absolute top-2 right-1.5 flex items-center gap-0.5 opacity-100 transition lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              startEdit(session);
                            }}
                            title={t.renameSession}
                            className="rounded-md p-1 text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setConfirmDeleteId(session.id);
                            }}
                            title={t.deleteSession}
                            className="rounded-md p-1 text-zinc-500 hover:bg-red-500/15 hover:text-red-300"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="border-t border-zinc-800/80 px-3 py-2.5 text-[11px] text-zinc-500">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-emerald-400" />
            <span>{t.sqliteStorage}</span>
          </div>
          {authRequired && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
              title={t.lock}
            >
              <LogOut className="h-3 w-3" />
              {t.lock}
            </button>
          )}
        </div>
      </div>
    </aside>
  );
}
