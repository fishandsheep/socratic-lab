import type { TutorId, TutorSelection } from '../shared/types.js';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentId,
  LearningDepth,
  MessageRecord,
  SessionRecord,
  SkillMapSnapshot,
  ToolCallRecord,
  TutorMode,
  UsageInfo,
  UserProfile,
  VoiceCloudProvider,
  VoiceConfigInput,
} from '../shared/types.js';
import {
  createDefaultUserProfile,
  sanitizeUserProfile,
  VALID_LEARNING_DEPTHS,
} from '../shared/socratic.js';

interface SessionRow {
  id: string;
  title: string;
  topic: string;
  agent_id: string;
  model_id: string | null;
  reasoning_effort: string | null;
  thinking_enabled: number;
  remote_session_id: string | null;
  tutor_mode: string;
  tutor_selection: TutorSelection;
  active_tutor: TutorId | null;
  tutor_reason: string | null;
  learning_depth: string | null;
  depth_confirmed: number | null;
  skill_map_json: string | null;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
  tutor_id: TutorId | null;
  id: string;
  session_id: string;
  role: string;
  content: string;
  thinking: string | null;
  tool_calls_json: string | null;
  terminal_context: string | null;
  usage_json: string | null;
  created_at: number;
}

export interface StoredVoiceConfig {
  provider: VoiceCloudProvider;
  apiKey: string;
  model: string | null;
  apiUrl: string | null;
  updatedAt: number;
}

function safeJsonParse<T>(raw: string | null | undefined): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

export class LearningStore {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ':memory:') {
      mkdirSync(dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS sessions (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        topic TEXT NOT NULL DEFAULT '',
        agent_id TEXT NOT NULL,
        model_id TEXT,
        reasoning_effort TEXT,
        thinking_enabled INTEGER NOT NULL DEFAULT 1,
        remote_session_id TEXT,
        tutor_mode TEXT NOT NULL DEFAULT 'socratic',
        learning_depth TEXT NOT NULL DEFAULT 'medium',
        depth_confirmed INTEGER NOT NULL DEFAULT 0,
        skill_map_json TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        thinking TEXT,
        tool_calls_json TEXT,
        terminal_context TEXT,
        usage_json TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value_json TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at ASC);
    `);

    // Smooth migration for existing databases
    const cols = this.db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
    for (const [name, definition] of [
      ['tutor_selection', "TEXT NOT NULL DEFAULT 'socrates'"],
      ['active_tutor', "TEXT DEFAULT 'socrates'"],
      ['tutor_reason', 'TEXT'],
    ]) {
      if (!cols.some((c) => c.name === name)) {
        this.db.exec(`ALTER TABLE sessions ADD COLUMN ${name} ${definition}`);
      }
    }
    if (!this.db.prepare("SELECT 1 FROM pragma_table_info('messages') WHERE name='tutor_id'").get()) {
      this.db.exec('ALTER TABLE messages ADD COLUMN tutor_id TEXT');
    }
    if (!cols.some((c) => c.name === 'skill_map_json')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN skill_map_json TEXT;');
    }
    if (!cols.some((c) => c.name === 'reasoning_effort')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN reasoning_effort TEXT;');
    }
    if (!cols.some((c) => c.name === 'thinking_enabled')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN thinking_enabled INTEGER NOT NULL DEFAULT 1;');
    }
    if (!cols.some((c) => c.name === 'learning_depth')) {
      this.db.exec("ALTER TABLE sessions ADD COLUMN learning_depth TEXT NOT NULL DEFAULT 'medium';");
    }
    if (!cols.some((c) => c.name === 'depth_confirmed')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN depth_confirmed INTEGER NOT NULL DEFAULT 0;');
    }
  }

  private normalizeDepth(raw: string | null | undefined, fallback: LearningDepth = 'medium'): LearningDepth {
    return raw && VALID_LEARNING_DEPTHS.includes(raw as LearningDepth)
      ? (raw as LearningDepth)
      : fallback;
  }

  getUserProfile(): UserProfile {
    const row = this.db
      .prepare('SELECT value_json, updated_at FROM settings WHERE key = ?')
      .get('user_profile') as { value_json: string; updated_at: number } | undefined;
    if (!row) return createDefaultUserProfile();
    const parsed = safeJsonParse<Partial<UserProfile>>(row.value_json);
    return sanitizeUserProfile(
      { ...(parsed ?? {}), updatedAt: parsed?.updatedAt ?? row.updated_at },
      createDefaultUserProfile(),
    );
  }

  saveUserProfile(patch: Partial<UserProfile>): UserProfile {
    const current = this.getUserProfile();
    const now = Date.now();
    const next = sanitizeUserProfile({ ...patch, updatedAt: now }, current);
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run('user_profile', JSON.stringify(next), now);
    return next;
  }

  getVoiceConfig(): StoredVoiceConfig | null {
    const row = this.db
      .prepare('SELECT value_json, updated_at FROM settings WHERE key = ?')
      .get('voice_stt_config') as { value_json: string; updated_at: number } | undefined;
    if (!row) return null;
    const parsed = safeJsonParse<Partial<StoredVoiceConfig>>(row.value_json);
    if (!parsed || !parsed.apiKey?.trim()) return null;
    const provider: VoiceCloudProvider =
      parsed.provider === 'siliconflow' || parsed.provider === 'groq' || parsed.provider === 'custom'
        ? parsed.provider
        : 'siliconflow';
    return {
      provider,
      apiKey: parsed.apiKey.trim(),
      model: parsed.model?.trim() || null,
      apiUrl: parsed.apiUrl?.trim() || null,
      updatedAt: parsed.updatedAt ?? row.updated_at,
    };
  }

  saveVoiceConfig(input: VoiceConfigInput): StoredVoiceConfig {
    const now = Date.now();
    const next: StoredVoiceConfig = {
      provider: input.provider,
      apiKey: input.apiKey.trim(),
      model: input.model?.trim() || null,
      apiUrl: input.apiUrl?.trim() || null,
      updatedAt: now,
    };
    this.db
      .prepare(
        `INSERT INTO settings (key, value_json, updated_at)
         VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      )
      .run('voice_stt_config', JSON.stringify(next), now);
    return next;
  }

  clearVoiceConfig(): void {
    this.db.prepare('DELETE FROM settings WHERE key = ?').run('voice_stt_config');
  }

  private mapSession(row: SessionRow): SessionRecord {
    return {
      id: row.id,
      title: row.title,
      topic: row.topic,
      agentId: row.agent_id as AgentId,
      modelId: row.model_id,
      reasoningEffort: row.reasoning_effort ?? null,
      thinkingEnabled: row.thinking_enabled !== 0,
      remoteSessionId: row.remote_session_id,
      tutorMode: 'socratic',
      tutorSelection: row.tutor_selection,
      activeTutorId: row.active_tutor,
      tutorSelectionReason: row.tutor_reason,
      learningDepth: this.normalizeDepth(row.learning_depth),
      depthConfirmed: row.depth_confirmed === 1,
      skillMap: safeJsonParse<SkillMapSnapshot>(row.skill_map_json) ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapMessage(row: MessageRow): MessageRecord {
    return {
      id: row.id,
      sessionId: row.session_id,
      tutorId: row.role === 'assistant' ? row.tutor_id ?? 'socrates' : undefined,
      role: row.role as MessageRecord['role'],
      content: row.content,
      thinking: row.thinking,
      toolCalls: safeJsonParse<ToolCallRecord[]>(row.tool_calls_json) ?? [],
      terminalContext: row.terminal_context,
      usage: safeJsonParse<UsageInfo>(row.usage_json) ?? null,
      createdAt: row.created_at,
    };
  }

  listSessions(): SessionRecord[] {
    const stmt = this.db.prepare(
      'SELECT * FROM sessions ORDER BY updated_at DESC',
    );
    const rows = stmt.all() as unknown as SessionRow[];
    return rows.map((r) => this.mapSession(r));
  }

  getSession(id: string): SessionRecord | null {
    const stmt = this.db.prepare('SELECT * FROM sessions WHERE id = ?');
    const row = stmt.get(id) as unknown as SessionRow | undefined;
    return row ? this.mapSession(row) : null;
  }

  createSession(input: {
    title?: string;
    topic?: string;
    agentId: AgentId;
    modelId?: string | null;
    reasoningEffort?: string | null;
    thinkingEnabled?: boolean;
    tutorMode?: TutorMode;
    tutorSelection?: TutorSelection;
    recommendedTutor?: TutorId;
    learningDepth?: LearningDepth;
    depthConfirmed?: boolean;
  }): SessionRecord {
    const now = Date.now();
    const id = randomUUID();
    const title = (input.title?.trim() || input.topic?.trim() || 'New Learning Session').slice(0, 120);
    const topic = (input.topic?.trim() || '').slice(0, 200);
    const tutorSelection = input.tutorSelection ?? (input.tutorMode ? 'socrates' : 'auto');
    const activeTutorId = tutorSelection === 'auto' ? input.recommendedTutor ?? null : tutorSelection;
    const tutorSelectionReason = tutorSelection === 'auto' && activeTutorId ? 'topic' : null;
    const tutorMode: TutorMode = 'socratic';
    const thinkingEnabled = input.thinkingEnabled !== false;
    const defaultDepth = this.getUserProfile().defaultDepth;
    const learningDepth = this.normalizeDepth(input.learningDepth, defaultDepth);
    const depthConfirmed = Boolean(input.depthConfirmed);

    this.db
      .prepare(
        `INSERT INTO sessions (id, title, topic, agent_id, model_id, reasoning_effort, thinking_enabled, remote_session_id, tutor_mode, tutor_selection, active_tutor, tutor_reason, learning_depth, depth_confirmed, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        title,
        topic,
        input.agentId,
        input.modelId ?? null,
        input.reasoningEffort ?? null,
        thinkingEnabled ? 1 : 0,
        tutorMode, tutorSelection, activeTutorId, tutorSelectionReason,
        learningDepth,
        depthConfirmed ? 1 : 0,
        now,
        now,
      );

    return {
      id,
      title,
      topic,
      agentId: input.agentId,
      modelId: input.modelId ?? null,
      reasoningEffort: input.reasoningEffort ?? null,
      thinkingEnabled,
      remoteSessionId: null,
      tutorMode, tutorSelection, activeTutorId, tutorSelectionReason,
      learningDepth,
      depthConfirmed,
      skillMap: null,
      createdAt: now,
      updatedAt: now,
    };
  }

  updateSession(
    id: string,
    patch: Partial<{
      title: string;
      topic: string;
      agentId: AgentId;
      modelId: string | null;
      reasoningEffort: string | null;
      thinkingEnabled: boolean;
      remoteSessionId: string | null;
      tutorMode: TutorMode;
      tutorSelection: TutorSelection;
      activeTutorId: TutorId;
      tutorSelectionReason: string;
      learningDepth: LearningDepth;
      depthConfirmed: boolean;
      skillMap: SkillMapSnapshot | null;
    }>,
  ): SessionRecord | null {
    const existing = this.getSession(id);
    if (!existing) return null;

    const now = Date.now();
    const nextTitle = patch.title !== undefined ? patch.title.trim().slice(0, 120) || existing.title : existing.title;
    const nextTopic = patch.topic !== undefined ? patch.topic.trim().slice(0, 200) : existing.topic;
    const nextAgentId = patch.agentId ?? existing.agentId;
    const nextModelId = patch.modelId !== undefined ? patch.modelId : existing.modelId;
    const nextEffort =
      patch.reasoningEffort !== undefined
        ? patch.reasoningEffort
        : patch.agentId && patch.agentId !== existing.agentId
          ? null
          : existing.reasoningEffort;
    const nextThinking =
      patch.thinkingEnabled !== undefined
        ? patch.thinkingEnabled
        : existing.thinkingEnabled;
    const nextRemote = patch.tutorSelection ? null :
      patch.remoteSessionId !== undefined
        ? patch.remoteSessionId
        : patch.agentId && patch.agentId !== existing.agentId
          ? null
          : existing.remoteSessionId;
    const tutorSelection = patch.tutorSelection ?? existing.tutorSelection;
    const activeTutorId = patch.tutorSelection === 'auto' ? null
      : patch.tutorSelection ?? patch.activeTutorId ?? existing.activeTutorId;
    const tutorSelectionReason = patch.tutorSelection ? null
      : patch.tutorSelectionReason ?? existing.tutorSelectionReason ?? null;
    const nextMode = patch.tutorMode ?? existing.tutorMode;
    const nextDepth =
      patch.learningDepth !== undefined
        ? this.normalizeDepth(patch.learningDepth, existing.learningDepth)
        : existing.learningDepth;
    const nextDepthConfirmed =
      patch.depthConfirmed !== undefined
        ? patch.depthConfirmed
        : existing.depthConfirmed;
    const nextSkillMap = patch.skillMap !== undefined ? patch.skillMap : existing.skillMap ?? null;

    this.db
      .prepare(
        `UPDATE sessions
         SET title = ?, topic = ?, agent_id = ?, model_id = ?, reasoning_effort = ?, thinking_enabled = ?, remote_session_id = ?, tutor_mode = ?, tutor_selection = ?, active_tutor = ?, tutor_reason = ?, learning_depth = ?, depth_confirmed = ?, skill_map_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTitle,
        nextTopic,
        nextAgentId,
        nextModelId,
        nextEffort,
        nextThinking ? 1 : 0,
        nextRemote,
        nextMode, tutorSelection, activeTutorId, tutorSelectionReason,
        nextDepth,
        nextDepthConfirmed ? 1 : 0,
        nextSkillMap ? JSON.stringify(nextSkillMap) : null,
        now,
        id,
      );

    return {
      ...existing,
      title: nextTitle,
      topic: nextTopic,
      agentId: nextAgentId,
      modelId: nextModelId,
      reasoningEffort: nextEffort,
      thinkingEnabled: nextThinking,
      remoteSessionId: nextRemote,
      tutorMode: nextMode, tutorSelection, activeTutorId, tutorSelectionReason,
      learningDepth: nextDepth,
      depthConfirmed: nextDepthConfirmed,
      skillMap: nextSkillMap,
      updatedAt: now,
    };
  }

  deleteSession(id: string): boolean {
    const result = this.db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return Number(result.changes) > 0;
  }

  listMessages(sessionId: string): MessageRecord[] {
    const stmt = this.db.prepare(
      'SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC',
    );
    const rows = stmt.all(sessionId) as unknown as MessageRow[];
    return rows.map((r) => this.mapMessage(r));
  }

  replaceUserTurn(sessionId: string, edit: { messageId: string; lastId: string }, content: string,
    skillMap: SkillMapSnapshot | null, tutor?: TutorId) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const history = this.listMessages(sessionId);
      if (history.at(-1)?.id !== edit.lastId) throw new Error('Conversation changed');
      const index = history.findIndex(m => m.id === edit.messageId && m.role === 'user');
      if (index < 0) throw new Error('User message not found');
      const original = history[index];
      const session = this.getSession(sessionId)!;
      const oldTitle = original.content.trim().replace(/\s+/g, ' ').slice(0, 64);
      const newTitle = content.replace(/\s+/g, ' ').slice(0, 64);
      this.db.prepare(`
        DELETE FROM messages WHERE session_id = ? AND
          (created_at > ? OR (created_at = ? AND rowid >=
            (SELECT rowid FROM messages WHERE id = ?)))
      `).run(sessionId, original.createdAt, original.createdAt, edit.messageId);
      this.updateSession(sessionId, {
        remoteSessionId: null,
        skillMap,
        ...(tutor && { activeTutorId: tutor, tutorSelectionReason: 'intent' }),
        title: index === 0 && session.title === oldTitle ? newTitle : session.title,
        topic: index === 0 ? newTitle : session.topic,
      });
      const message = this.addMessage({
        sessionId, role: 'user', content, terminalContext: original.terminalContext,
      });
      this.db.exec('COMMIT');
      return message;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  addMessage(input: {
    id?: string;
    sessionId: string;
    tutorId?: TutorId;
    role: MessageRecord['role'];
    content: string;
    thinking?: string | null;
    toolCalls?: ToolCallRecord[];
    terminalContext?: string | null;
    usage?: UsageInfo | null;
  }): MessageRecord {
    const id = input.id ?? randomUUID();
    const now = Date.now();
    const toolCalls = input.toolCalls ?? [];

    this.db
      .prepare(
        `INSERT INTO messages (id, session_id, role, content, thinking, tool_calls_json, terminal_context, usage_json, tutor_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.sessionId,
        input.role,
        input.content,
        input.thinking ?? null,
        toolCalls.length > 0 ? JSON.stringify(toolCalls) : null,
        input.terminalContext ?? null,
        input.usage ? JSON.stringify(input.usage) : null,
        input.tutorId ?? null,
        now,
      );

    this.db
      .prepare('UPDATE sessions SET updated_at = ? WHERE id = ?')
      .run(now, input.sessionId);

    return {
      id,
      sessionId: input.sessionId,
      role: input.role,
      content: input.content,
      thinking: input.thinking ?? null,
      toolCalls,
      terminalContext: input.terminalContext ?? null,
      tutorId: input.tutorId,
      usage: input.usage ?? null,
      createdAt: now,
    };
  }

  close(): void {
    this.db.close();
  }
}
