import { useEffect, useState, type FormEvent } from 'react';
import { Check, Gauge, Sparkles, UserCog, X } from 'lucide-react';
import type {
  LearnerRolePreset,
  LearningDepth,
  Locale,
  TutorStylePreset,
  UserProfile,
  UserProfileInput,
} from '../../shared/types.js';
import {
  LEARNER_ROLE_PRESETS,
  LEARNING_DEPTH_META,
  TUTOR_STYLE_PRESETS,
  VALID_LEARNING_DEPTHS,
} from '../../shared/socratic.js';
import { MESSAGES } from '../i18n.js';

interface ProfileModalProps {
  open: boolean;
  locale: Locale;
  profile: UserProfile;
  saving?: boolean;
  error?: string | null;
  onClose: () => void;
  onSave: (patch: UserProfileInput) => Promise<void> | void;
}

export function ProfileModal({
  open,
  locale,
  profile,
  saving = false,
  error = null,
  onClose,
  onSave,
}: ProfileModalProps) {
  const t = MESSAGES[locale];
  const [learnerRole, setLearnerRole] = useState<LearnerRolePreset>(profile.learnerRole);
  const [learnerBackground, setLearnerBackground] = useState(profile.learnerBackground);
  const [tutorStyle, setTutorStyle] = useState<TutorStylePreset>(profile.tutorStyle);
  const [tutorStyleNote, setTutorStyleNote] = useState(profile.tutorStyleNote);
  const [defaultDepth, setDefaultDepth] = useState<LearningDepth>(profile.defaultDepth);

  useEffect(() => {
    if (!open) return;
    setLearnerRole(profile.learnerRole);
    setLearnerBackground(profile.learnerBackground);
    setTutorStyle(profile.tutorStyle);
    setTutorStyleNote(profile.tutorStyleNote);
    setDefaultDepth(profile.defaultDepth);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void onSave({
      learnerRole,
      learnerBackground: learnerBackground.trim(),
      tutorStyle,
      tutorStyleNote: tutorStyleNote.trim(),
      defaultDepth,
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-modal-title"
      className="ui-modal-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="ui-modal-card flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-[var(--bg-elevated)] shadow-2xl ring-1 ring-[var(--hairline-strong)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--hairline)] px-5 py-4">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-ink)]">
              <UserCog className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2
                id="profile-modal-title"
                className="text-sm font-semibold text-[var(--ink-primary)]"
              >
                {t.profileModalTitle}
              </h2>
              <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-secondary)]">
                {t.profileModalSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label={t.cancel}
            className="ui-press rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Section 1: Learner Profile */}
          <section className="space-y-2.5">
            <div>
              <h3 className="text-xs font-semibold text-[var(--ink-primary)]">
                {t.profileRoleSectionTitle}
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                {t.profileRoleSectionDesc}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {LEARNER_ROLE_PRESETS.map((role) => {
                const selected = role.id === learnerRole;
                return (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setLearnerRole(role.id)}
                    className={`ui-press flex flex-col rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--hairline)] bg-[var(--bg-surface)] hover:border-[var(--hairline-strong)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-primary)]">
                        {role.label[locale]}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />}
                    </div>
                    <span className="mt-1 text-xs leading-snug text-[var(--ink-secondary)]">
                      {role.hint[locale]}
                    </span>
                  </button>
                );
              })}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                {t.profileBackgroundLabel}
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={learnerBackground}
                onChange={(e) => setLearnerBackground(e.target.value)}
                placeholder={t.profileBackgroundPlaceholder}
                className="w-full resize-none rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] transition focus:ring-[var(--accent-ring)]"
              />
            </div>
          </section>

          {/* Section 2: AI Tutor Persona */}
          <section className="space-y-2.5 border-t border-[var(--hairline)] pt-4">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
              <div>
                <h3 className="text-xs font-semibold text-[var(--ink-primary)]">
                  {t.profileStyleSectionTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {t.profileStyleSectionDesc}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {TUTOR_STYLE_PRESETS.map((style) => {
                const selected = style.id === tutorStyle;
                return (
                  <button
                    key={style.id}
                    type="button"
                    onClick={() => setTutorStyle(style.id)}
                    className={`ui-press flex flex-col rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--hairline)] bg-[var(--bg-surface)] hover:border-[var(--hairline-strong)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-primary)]">
                        {style.label[locale]}
                      </span>
                      {selected && <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />}
                    </div>
                    <span className="mt-1 text-xs leading-snug text-[var(--ink-secondary)]">
                      {style.hint[locale]}
                    </span>
                  </button>
                );
              })}
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--ink-secondary)]">
                {t.profileStyleNoteLabel}
              </label>
              <textarea
                rows={2}
                maxLength={300}
                value={tutorStyleNote}
                onChange={(e) => setTutorStyleNote(e.target.value)}
                placeholder={t.profileStyleNotePlaceholder}
                className="w-full resize-none rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-xs leading-relaxed text-[var(--ink-primary)] outline-none ring-1 ring-[var(--hairline)] transition focus:ring-[var(--accent-ring)]"
              />
            </div>
          </section>

          {/* Section 3: Default Learning Depth */}
          <section className="space-y-2.5 border-t border-[var(--hairline)] pt-4">
            <div className="flex items-start gap-2">
              <Gauge className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-ink)]" />
              <div>
                <h3 className="text-xs font-semibold text-[var(--ink-primary)]">
                  {t.profileDefaultDepthTitle}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {t.profileDefaultDepthDesc}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {VALID_LEARNING_DEPTHS.map((id) => {
                const meta = LEARNING_DEPTH_META[id];
                const selected = id === defaultDepth;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setDefaultDepth(id)}
                    className={`ui-press flex flex-col rounded-xl border px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                        : 'border-[var(--hairline)] bg-[var(--bg-surface)] hover:border-[var(--hairline-strong)] hover:bg-[var(--bg-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-xs font-semibold text-[var(--ink-primary)]">
                        {meta.label[locale]}
                      </span>
                      <span className="tabular-nums-mono text-xs text-[var(--accent-ink)]">
                        {meta.roundsText[locale]}
                      </span>
                    </div>
                    <span className="mt-1 text-xs leading-snug text-[var(--ink-secondary)]">
                      {meta.summary[locale]}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--hairline)] px-5 py-3.5">
          {error ? (
            <div className="min-w-0 flex-1 truncate rounded-lg bg-[var(--status-err-bg)] px-2.5 py-1 text-xs text-[var(--status-err-ink)]">
              {error}
            </div>
          ) : (
            <div />
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={onClose}
              className="ui-press rounded-lg bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-50"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="ui-press rounded-lg bg-[var(--accent)] px-4 py-1.5 text-xs font-semibold text-[var(--accent-on-solid)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {t.profileSaveBtn}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
