import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  LogOut,
  PanelLeftClose,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  X,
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
  onDelete: (id: string) => Promise<void> | void;
  onLogout: () => void;
  onCollapseDesktop?: () => void;
  onCloseMobile?: () => void;
}

const AGENT_META: Record<AgentId, { label: string; dot: string; text: string }> = {
  antigravity: { label: 'agy', dot: 'bg-sky-400', text: 'text-sky-300/90' },
  opencode: { label: 'opencode', dot: 'bg-emerald-400', text: 'text-emerald-300/90' },
  codex: { label: 'codex', dot: 'bg-violet-400', text: 'text-violet-300/90' },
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
  onCollapseDesktop,
  onCloseMobile,
}: SidebarProps) {
  const t = MESSAGES[locale];
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [pendingDeleteSession, setPendingDeleteSession] = useState<SessionRecord | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingDeleteSession) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPendingDeleteSession(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingDeleteSession]);

  function formatRelativeTime(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 60) return t.justNow;
    if (diffSec < 3600) return t.minsAgo(Math.floor(diffSec / 60));
    if (diffSec < 86400) return t.hoursAgo(Math.floor(diffSec / 3600));
    return new Date(ts).toLocaleDateString(locale === 'zh' ? 'zh-CN' : 'en-US');
  }

  function startEdit(session: SessionRecord) {
    setPendingDeleteSession(null);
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

  async function confirmDelete(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setPendingDeleteSession(null);
    try {
      await onDelete(id);
    } finally {
      setDeletingId(null);
    }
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
    <aside className="flex h-full w-full flex-col border-r border-zinc-800/70 bg-[#0a0a0d]">
      {/* Aligned h-12 Header */}
      <div className="flex h-12 shrink-0 items-center justify-between border-b border-zinc-800/70 px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 text-zinc-200">
            <BookOpen className="h-3.5 w-3.5" />
          </div>
          <span className="truncate text-[13px] font-semibold tracking-tight text-zinc-100">
            {t.appName}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {onCollapseDesktop && (
            <button
              type="button"
              onClick={onCollapseDesktop}
              className="hidden h-7 w-7 items-center justify-center rounded-lg text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200 lg:inline-flex"
              title={t.collapseSidebar}
              aria-label={t.collapseSidebar}
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-900 hover:text-zinc-200 lg:hidden"
              aria-label="Close sidebar"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Subtle New Session + Search */}
      <div className="space-y-2 p-3">
        <button
          type="button"
          onClick={onCreate}
          className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/90 px-3 py-2 text-xs font-medium text-zinc-100 transition hover:border-zinc-700 hover:bg-zinc-800/90"
        >
          <Plus className="h-3.5 w-3.5 text-zinc-300" />
          <span>{t.newSession}</span>
        </button>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchHistory}
            className="w-full rounded-xl border border-transparent bg-zinc-900/50 py-1.5 pr-2.5 pl-8 text-xs text-zinc-200 placeholder-zinc-600 outline-none transition focus:border-zinc-800 focus:bg-zinc-900/90"
          />
        </div>
      </div>

      {/* Session List */}
      <div className="flex-1 overflow-y-auto px-2 pb-3">
        {filtered.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs leading-relaxed text-zinc-600">
            {sessions.length === 0 ? t.noSessionsYet : t.noMatchingSessions}
          </div>
        ) : (
          <ul className="space-y-1">
            {filtered.map((session) => {
              const active = session.id === activeSessionId;
              const agentMeta = AGENT_META[session.agentId];
              const isEditing = editingId === session.id;
              const isDeleting = deletingId === session.id;

              return (
                <li key={session.id} className="group relative">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => submitEdit(e, session.id)}
                      className="flex items-center gap-1 rounded-xl border border-zinc-700 bg-zinc-900 p-2"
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
                        className="rounded-md p-1 text-emerald-400 hover:bg-zinc-800"
                        title={t.renameSession}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800"
                        title={t.cancel}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={isDeleting}
                        onClick={() => {
                          setPendingDeleteSession(null);
                          onSelect(session.id);
                        }}
                        className={`w-full rounded-xl px-3 py-2.5 text-left transition disabled:opacity-40 ${
                          active
                            ? 'border border-zinc-800/90 bg-zinc-900/90 text-zinc-100'
                            : 'border border-transparent text-zinc-400 hover:bg-zinc-900/45 hover:text-zinc-200'
                        }`}
                      >
                        <div className="truncate pr-11 text-xs font-medium text-zinc-200">
                          {session.title}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-[10px]">
                          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-mono">
                            <span className={`h-1.5 w-1.5 rounded-full ${agentMeta.dot}`} />
                            <span className={agentMeta.text}>{agentMeta.label}</span>
                          </span>
                          <span className="shrink-0 text-zinc-700">·</span>
                          <span className="shrink-0 whitespace-nowrap text-zinc-500">
                            {session.tutorMode === 'socratic' ? t.socraticMode : t.directMode}
                          </span>
                          <span className="ml-auto shrink-0 whitespace-nowrap text-zinc-600">
                            {formatRelativeTime(session.updatedAt)}
                          </span>
                        </div>
                        {session.skillMap && (
                          <div className="mt-2 flex items-center gap-2">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800/80">
                              <div
                                className="h-full rounded-full bg-emerald-400/75 transition-all"
                                style={{
                                  width: `${Math.min(100, Math.max(0, session.skillMap.overallPercent))}%`,
                                }}
                              />
                            </div>
                            <span className="shrink-0 whitespace-nowrap font-mono text-[10px] leading-none text-zinc-400">
                              {session.skillMap.overallPercent}%
                            </span>
                          </div>
                        )}
                      </button>

                      <div className="absolute top-2 right-1.5 flex items-center gap-0.5 opacity-100 transition lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(session);
                          }}
                          title={t.renameSession}
                          className="rounded-md p-1 text-zinc-500 transition hover:bg-zinc-800 hover:text-zinc-200"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteSession(session);
                          }}
                          title={t.deleteSession}
                          className="rounded-md p-1 text-zinc-500 transition hover:bg-red-500/15 hover:text-red-300"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Whisper-quiet Footer */}
      <div className="flex h-9 shrink-0 items-center justify-between border-t border-zinc-800/60 px-3.5 text-[11px] text-zinc-600">
        <div className="flex items-center gap-1.5">
          <Shield className="h-3 w-3 text-emerald-500/80" />
          <span>{t.sqliteStorage}</span>
        </div>
        {authRequired && (
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-zinc-500 transition hover:bg-zinc-900 hover:text-zinc-200"
            title={t.lock}
          >
            <LogOut className="h-3 w-3" />
            <span>{t.lock}</span>
          </button>
        )}
      </div>

      {/* Clean centered delete confirmation modal */}
      {pendingDeleteSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-session-dialog-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setPendingDeleteSession(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-800 bg-zinc-950/95 p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-red-500/25 bg-red-500/10 text-red-400">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="delete-session-dialog-title"
                  className="text-sm font-semibold text-zinc-100"
                >
                  {t.deleteModalTitle}
                </h3>
                <p className="mt-1 truncate rounded-lg border border-zinc-800/80 bg-zinc-900/70 px-2.5 py-1.5 text-xs text-zinc-300">
                  {pendingDeleteSession.title}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  {t.deleteModalDesc}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteSession(null)}
                className="rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-zinc-100"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete(pendingDeleteSession.id)}
                className="rounded-lg bg-red-500/90 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-red-500"
              >
                {t.confirmDelete}
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
}
