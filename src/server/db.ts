import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AgentId,
  MessageRecord,
  SessionRecord,
  SkillMapSnapshot,
  ToolCallRecord,
  TutorMode,
  UsageInfo,
} from '../shared/types.js';

interface SessionRow {
  id: string;
  title: string;
  topic: string;
  agent_id: string;
  model_id: string | null;
  remote_session_id: string | null;
  tutor_mode: string;
  skill_map_json: string | null;
  created_at: number;
  updated_at: number;
}

interface MessageRow {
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
        remote_session_id TEXT,
        tutor_mode TEXT NOT NULL DEFAULT 'socratic',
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

      CREATE INDEX IF NOT EXISTS idx_sessions_updated ON sessions(updated_at DESC);
      CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at ASC);
    `);

    // Smooth migration for existing databases created before skill_map_json existed
    const cols = this.db.prepare('PRAGMA table_info(sessions)').all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === 'skill_map_json')) {
      this.db.exec('ALTER TABLE sessions ADD COLUMN skill_map_json TEXT;');
    }
  }

  private mapSession(row: SessionRow): SessionRecord {
    return {
      id: row.id,
      title: row.title,
      topic: row.topic,
      agentId: row.agent_id as AgentId,
      modelId: row.model_id,
      remoteSessionId: row.remote_session_id,
      tutorMode: (row.tutor_mode === 'direct' ? 'direct' : 'socratic') as TutorMode,
      skillMap: safeJsonParse<SkillMapSnapshot>(row.skill_map_json) ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private mapMessage(row: MessageRow): MessageRecord {
    return {
      id: row.id,
      sessionId: row.session_id,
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
    tutorMode?: TutorMode;
  }): SessionRecord {
    const now = Date.now();
    const id = randomUUID();
    const title = (input.title?.trim() || input.topic?.trim() || 'New Learning Session').slice(0, 120);
    const topic = (input.topic?.trim() || '').slice(0, 200);
    const tutorMode: TutorMode = input.tutorMode === 'direct' ? 'direct' : 'socratic';

    this.db
      .prepare(
        `INSERT INTO sessions (id, title, topic, agent_id, model_id, remote_session_id, tutor_mode, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      )
      .run(id, title, topic, input.agentId, input.modelId ?? null, tutorMode, now, now);

    return {
      id,
      title,
      topic,
      agentId: input.agentId,
      modelId: input.modelId ?? null,
      remoteSessionId: null,
      tutorMode,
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
      remoteSessionId: string | null;
      tutorMode: TutorMode;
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
    const nextRemote =
      patch.remoteSessionId !== undefined
        ? patch.remoteSessionId
        : patch.agentId && patch.agentId !== existing.agentId
          ? null
          : existing.remoteSessionId;
    const nextMode = patch.tutorMode ?? existing.tutorMode;
    const nextSkillMap = patch.skillMap !== undefined ? patch.skillMap : existing.skillMap ?? null;

    this.db
      .prepare(
        `UPDATE sessions
         SET title = ?, topic = ?, agent_id = ?, model_id = ?, remote_session_id = ?, tutor_mode = ?, skill_map_json = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        nextTitle,
        nextTopic,
        nextAgentId,
        nextModelId,
        nextRemote,
        nextMode,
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
      remoteSessionId: nextRemote,
      tutorMode: nextMode,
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
      'SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC',
    );
    const rows = stmt.all(sessionId) as unknown as MessageRow[];
    return rows.map((r) => this.mapMessage(r));
  }

  addMessage(input: {
    id?: string;
    sessionId: string;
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
        `INSERT INTO messages (id, session_id, role, content, thinking, tool_calls_json, terminal_context, usage_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      usage: input.usage ?? null,
      createdAt: now,
    };
  }

  close(): void {
    this.db.close();
  }
}
