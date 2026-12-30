import { Button } from './knowns/Button.js';
import { SidebarHeader, SidebarContent, SidebarFooter } from './knowns/Sidebar.js';
import { tutors } from '../../shared/tutors/registry.js';
import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Orbit,
  History,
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

const AGENT_META: Record<AgentId, { label: string; dot: string }> = {
  antigravity: { label: 'agy', dot: 'bg-sky-400' },
  opencode: { label: 'opencode', dot: 'bg-[var(--status-ok)]' },
  codex: { label: 'codex', dot: 'bg-violet-400' },
};

/**
 * Strips repetitive Socratic starter-prompt prefixes for scannable sidebar display
 * while preserving the underlying persisted title for editing/storage.
 */
export function formatSessionDisplayTitle(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(
      /^(?:请用苏格拉底式教学(?:带我)?(?:深入)?(?:掌握|理解|搞懂|学习)\s*|Teach me\s+)/i,
      '',
    );
  return cleaned || raw;
}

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
    <aside className="flex h-full w-full flex-col border-r border-[var(--hairline)] bg-[var(--bg-pane)]">
      <SidebarHeader>
        <div className="flex h-14 shrink-0 items-center justify-between px-1">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex size-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--accent)] text-[var(--accent-on-solid)]">
              <Orbit className="size-5" />
            </div>
            <span className="truncate text-base font-semibold tracking-tight text-[var(--ink-primary)]">
              {t.appName}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {onCollapseDesktop && (
              <button
                type="button"
                onClick={onCollapseDesktop}
                className="ui-press hidden h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:inline-flex"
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
                className="ui-press inline-flex h-7 w-7 items-center justify-center rounded-lg text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)] lg:hidden"
                aria-label="Close sidebar"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <Button
          type="button"
          onClick={onCreate}
          size="lg" className="w-full"
        >
          <Plus className="size-4" />
          <span>{t.newSession}</span>
        </Button>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
          <input
            type="text"
            aria-label={t.searchHistory}
            onKeyDown={event => {
              if (event.key === 'Escape') setQuery('');
            }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchHistory}
            className="h-9 w-full rounded-[10px] bg-[var(--bg-canvas)]/70 py-1.5 pr-3 pl-8.5 text-xs text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] transition focus:bg-[var(--bg-canvas)] focus:ring-[var(--accent-ring)]"
          />
        </div>
      </SidebarHeader>
      <SidebarContent>
        <div className="flex items-center gap-2 px-2 text-xs font-medium text-[var(--ink-muted)]">
          <History className="size-3.5" />
          {locale === 'zh' ? '学习记录' : 'History'}
          <span className="ml-auto tabular-nums">{filtered.length}</span>
        </div>
        {filtered.length === 0 ? (
          <div className="px-4 py-10 text-center text-xs leading-relaxed text-[var(--ink-muted)]">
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
                      className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-active)] p-2"
                    >
                      <input
                        autoFocus
                        type="text"
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setEditingId(null);
                        }}
                        className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--ink-primary)] outline-none"
                      />
                      <button
                        type="submit"
                        className="ui-press rounded-md p-1 text-[var(--status-ok-ink)] hover:bg-[var(--bg-surface)]"
                        title={t.renameSession}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingId(null)}
                        className="ui-press rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)]"
                        title={t.cancel}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        aria-current={active ? 'page' : undefined}
                        disabled={isDeleting}
                        onClick={() => {
                          setPendingDeleteSession(null);
                          onSelect(session.id);
                        }}
                        className={`ui-press relative w-full rounded-xl px-3 py-2.5 text-left disabled:opacity-40 ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
                            : 'bg-transparent text-[var(--ink-secondary)] hover:bg-[var(--bg-surface)]/55'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full bg-[var(--accent)]"
                          />
                        )}
                        <div
                          className="truncate pr-12 text-[13px] font-medium leading-snug text-[var(--ink-primary)]"
                          title={session.title}
                        >
                          {formatSessionDisplayTitle(session.title)}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                          <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap tabular-nums-mono">
                            <span className={`h-1.5 w-1.5 rounded-full ${agentMeta.dot}`} />
                            <span>{agentMeta.label}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0 whitespace-nowrap">
                            {session.activeTutorId ? tutors[session.activeTutorId][locale] : (locale === 'zh' ? '自动选择' : 'Auto')}
                          </span>
                          <span className="ml-auto shrink-0 whitespace-nowrap tabular-nums">
                            {formatRelativeTime(session.updatedAt)}
                          </span>
                        </div>
                        {session.skillMap && (
                          <div className="mt-2 flex items-center gap-2">
                            <div className="h-1 flex-1 overflow-hidden rounded-full bg-[var(--bg-surface-active)]">
                              <div
                                className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                                style={{
                                  width: `${Math.min(100, Math.max(0, session.skillMap.overallPercent))}%`,
                                }}
                              />
                            </div>
                            <span className="shrink-0 whitespace-nowrap tabular-nums-mono text-xs leading-none text-[var(--ink-muted)]">
                              {session.skillMap.overallPercent}%
                            </span>
                          </div>
                        )}
                      </button>

                      <div className="absolute top-2 right-1.5 flex items-center gap-0.5 opacity-100 transition-opacity duration-150 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(session);
                          }}
                          title={t.renameSession}
                          aria-label={t.renameSession}
                          className="ui-press rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPendingDeleteSession(session);
                          }}
                          title={t.deleteSession}
                          aria-label={t.deleteSession}
                          className="ui-press rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--status-err-bg)] hover:text-[var(--status-err-ink)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-1.5">
          <Shield className="h-3.5 w-3.5 text-[var(--status-ok-ink)]" />
          <span>{t.sqliteStorage}</span>
        </div>
        {authRequired && (
          <button
            type="button"
            onClick={onLogout}
            className="ui-press inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
            title={t.lock}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{t.lock}</span>
          </button>
        )}
      </SidebarFooter>

      {/* Delete Confirmation Modal */}
      {pendingDeleteSession && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-session-dialog-title"
          className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          onClick={() => setPendingDeleteSession(null)}
        >
          <div
            className="ui-modal-card w-full max-w-sm rounded-2xl bg-[var(--bg-elevated)] p-5 shadow-2xl ring-1 ring-[var(--hairline-strong)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--status-err-bg)] text-[var(--status-err-ink)]">
                <AlertTriangle className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <h3
                  id="delete-session-dialog-title"
                  className="text-sm font-semibold text-[var(--ink-primary)]"
                >
                  {t.deleteModalTitle}
                </h3>
                <p className="mt-1.5 truncate rounded-lg bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--ink-primary)]">
                  {pendingDeleteSession.title}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-[var(--ink-secondary)]">
                  {t.deleteModalDesc}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteSession(null)}
                className="ui-press rounded-lg bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)]"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => void confirmDelete(pendingDeleteSession.id)}
                className="ui-press rounded-lg bg-[var(--status-err)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-110"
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
