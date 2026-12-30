import { LabMark } from './LabMark.js';
import { Input } from './knowns/ui/input.js';
import { Button } from './knowns/ui/button.js';
import { SidebarHeader, SidebarContent, SidebarFooter } from './knowns/Sidebar.js';
import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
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
import type { Locale, SessionRecord } from '../../shared/types.js';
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
            <LabMark className="size-9 shrink-0" />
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

        <Button onClick={onCreate} size="lg" icon={<Plus />} className="w-full justify-start">
          {t.newSession}
        </Button>
        <Input
          type="search"
          icon={<Search className="size-4" />}
          aria-label={t.searchHistory}
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={t.searchHistory}
        />
      </SidebarHeader>
      <SidebarContent>
        <div className="flex items-center gap-2 px-2 pt-1 text-xs font-medium text-[var(--ink-secondary)]">
          {locale === 'zh' ? '学习记录' : 'History'}
          <span className="ml-auto min-w-5 rounded-md bg-[var(--bg-surface-active)] px-1.5 py-0.5 text-center text-[11px] tabular-nums">{filtered.length}</span>
        </div>
        {filtered.length === 0 ? (
          <div className="mx-1 rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs leading-relaxed text-muted-foreground">
            {sessions.length === 0 ? t.noSessionsYet : t.noMatchingSessions}
          </div>
        ) : (
          <ul className="space-y-1">
            {filtered.map((session) => {
              const active = session.id === activeSessionId;
              const isEditing = editingId === session.id;
              const isDeleting = deletingId === session.id;

              return (
                <li key={session.id} className="group relative rounded-xl">
                  {isEditing ? (
                    <form
                      onSubmit={(e) => submitEdit(e, session.id)}
                      className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface-active)] p-2"
                    >
                      <input
                        aria-label={t.renameSession}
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
                        className={`ui-press relative w-full rounded-xl px-3 py-2.5 text-left transition-colors disabled:opacity-40 ${
                          active
                            ? 'bg-[var(--accent-soft)] text-[var(--ink-primary)]'
                            : 'bg-transparent text-[var(--ink-secondary)] group-hover:bg-[var(--bg-surface)] group-focus-within:bg-[var(--bg-surface)]'
                        }`}
                      >
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full bg-[var(--accent)]"
                          />
                        )}
                        <span
                          className="block truncate pr-16 text-[13px] font-medium leading-5 pointer-fine:pr-0 pointer-fine:group-hover:pr-14 pointer-fine:group-focus-within:pr-14"
                          title={session.title}
                        >
                          {formatSessionDisplayTitle(session.title)}
                        </span>
                      </button>

                      <div className="absolute inset-y-0 right-2 flex items-center transition-opacity duration-150 pointer-fine:pointer-events-none pointer-fine:opacity-0 pointer-fine:group-hover:pointer-events-auto pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:pointer-events-auto pointer-fine:group-focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startEdit(session);
                          }}
                          title={t.renameSession}
                          aria-label={t.renameSession}
                          className="ui-press rounded-md p-2 text-[var(--ink-secondary)] pointer-fine:p-1.5 hover:bg-[var(--bg-surface-hover)] hover:text-[var(--ink-primary)]"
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
                          className="ui-press rounded-md p-2 text-[var(--ink-secondary)] pointer-fine:p-1.5 hover:bg-[var(--status-err-bg)] hover:text-[var(--status-err-ink)]"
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
