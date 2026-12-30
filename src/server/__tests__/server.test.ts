import { gunzipSync } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LearningStore } from '../db.js';
import { AuthManager } from '../auth.js';
import { AcpAgentAdapter } from '../agents/acp-adapter.js';
import { AgentOrchestrator } from '../agents/registry.js';
import { CodexAppServerAdapter } from '../agents/codex.js';
import { LabDistroManager } from '../lab.js';
import { createApp } from '../app.js';
import {
  formatTurnPrompt,
  getSessionWorkspaceDir,
  parseDepthPickerSpec,
  parseLabSetupPlan,
  parseNextConceptsSpec,
  parseSkillMapFromMarkdown,
  stripLabSetupBlocks,
} from '../../shared/socratic.js';
import { buildMarkdownExport } from '../../web/utils/exportNotes.js';
import type { AgentAdapter } from '../agents/types.js';
import type { AgentDescriptor, StreamEvent } from '../../shared/types.js';

function createStubAdapter(onApproval?: () => void): AgentAdapter {
  return {
    id: 'antigravity',
    async describe(): Promise<AgentDescriptor> {
      return {
        id: 'antigravity',
        name: 'Stub Agent',
        protocol: 'acp',
        command: 'stub',
        installed: true,
        verifiedOnHost: true,
        status: 'connected',
        models: [
          {
            id: 'test-model',
            name: 'Test Model',
            providerId: 'test',
            providerName: 'Test',
            displayName: 'Test Model',
          },
        ],
        effortOptions: [
          { id: 'low', name: 'Low' },
          { id: 'high', name: 'High' },
        ],
        defaultEffort: 'high',
      };
    },
    async startSession() {
      return {
        remoteSessionId: 'remote-1',
        models: [
          {
            id: 'test-model',
            name: 'Test Model',
            providerId: 'test',
            providerName: 'Test',
            displayName: 'Test Model',
          },
        ],
        currentModelId: 'test-model',
        effortOptions: [
          { id: 'low', name: 'Low' },
          { id: 'high', name: 'High' },
        ],
        currentEffort: 'high',
        resumed: false,
      };
    },
    async sendTurn(opts) {
      opts.emit({ type: 'thinking_delta', delta: 'Planning a Socratic question...' });
      if (opts.prompt.includes('TRIGGER_APPROVAL')) {
        onApproval?.();
        const decision = await opts.requestApproval({
          toolCallId: 'tc-1',
          title: 'Run shell probe',
          kind: 'execute',
          command: 'uname -a',
          options: [
            { id: 'allow_once', label: 'Allow Once', kind: 'allow_once' },
            { id: 'deny', label: 'Deny', kind: 'deny' },
          ],
        });
        opts.emit({ type: 'text_delta', delta: `Approval decision: ${decision}` });
      } else {
        opts.emit({ type: 'text_delta', delta: 'What do you think happens when fork() returns 0?' });
      }
      return { stopReason: 'end_turn' };
    },
    async cancelTurn() {},
    async dispose() {},
  };
}

describe('Socratic Lab backend', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'socratic-lab-test-'));

  after(() => {
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('migrates old sessions and replies to Socrates idempotently', () => {
    const path = join(tempDir, 'legacy-tutor.db');
    const store = new LearningStore(path);
    const { id } = store.createSession({ agentId: 'antigravity' });
    store.addMessage({ sessionId: id, role: 'assistant', content: 'Original' });
    store.close();
    const db = new DatabaseSync(path);
    db.exec(`
      ALTER TABLE sessions DROP COLUMN tutor_selection;
      ALTER TABLE sessions DROP COLUMN active_tutor;
      ALTER TABLE sessions DROP COLUMN tutor_reason;
      ALTER TABLE messages DROP COLUMN tutor_id;
    `);
    db.close();
    for (let i = 0; i < 2; i++) {
      const restored = new LearningStore(path);
      assert.equal(restored.getSession(id)?.activeTutorId, 'socrates');
      assert.equal(restored.listMessages(id)[0].tutorId, 'socrates');
      restored.close();
    }
  });

  it('prefers low on OpenCode, honors explicit effort and falls back to low when thinking is off', async () => {
    const store = new LearningStore(join(tempDir, 'opencode-effort.db'));
    const adapter: AgentAdapter = { ...createStubAdapter(), id: 'opencode' };
    const turns: Array<string | null | undefined> = [];
    adapter.startSession = async ({ reasoningEffort }) => ({
      remoteSessionId: 'remote',
      currentEffort: reasoningEffort ?? 'default',
      effortOptions: ['default', 'low', 'high'].map(id => ({ id, name: id })),
      models: [],
      resumed: false,
    });
    adapter.sendTurn = async ({ reasoningEffort, emit }) => {
      turns.push(reasoningEffort);
      emit({ type: 'text_delta', delta: 'Hello' });
      return {};
    };
    const runner = new AgentOrchestrator(store, process.cwd(), [adapter]);
    for (const [effort, thinking] of [[null, true], ['high', true], ['high', false]] as const) {
      const session = store.createSession({ agentId: 'opencode', reasoningEffort: effort, thinkingEnabled: thinking });
      const done = new Promise<void>((resolve, reject) => {
        runner.subscribe(session.id, event => {
          if (event.type === 'turn_done') resolve();
          if (event.type === 'error') reject(new Error(event.message));
        });
      });
      await runner.sendUserMessage({ sessionId: session.id, content: 'Explain DNS' });
      await done;
      assert.equal(store.getSession(session.id)?.reasoningEffort, effort ?? 'low');
    }
    assert.deepEqual(turns, ['low', null, 'low']);
    store.close();
  });

  it('edits only an owned user message, discards the tail and starts a fresh remote turn', async () => {
    const store = new LearningStore(':memory:');
    const adapter = createStubAdapter();
    const start = adapter.startSession;
    let prompt = '';
    adapter.startSession = async options => {
      assert.equal(options.resumeRemoteSessionId, null);
      return start(options);
    };
    adapter.sendTurn = async opts => {
      prompt = opts.prompt;
      opts.emit({ type: 'text_delta', delta: 'Replacement reply' });
      return {};
    };
    const runner = new AgentOrchestrator(store, process.cwd(), [adapter]);
    const { id } = store.createSession({ agentId: 'antigravity', depthConfirmed: true });
    const add = (role: 'user' | 'assistant', content: string) =>
      store.addMessage({ sessionId: id, role, content });
    add('user', 'Kept question');
    const kept = add('assistant', 'Kept reply');
    const old = store.addMessage({ sessionId: id, role: 'user', content: 'Obsolete', terminalContext: 'original output' });
    add('assistant', 'Discarded answer');
    add('user', 'Discarded question');
    const tail = add('assistant', 'Discarded end');
    store.updateSession(id, { remoteSessionId: 'old-thread' });
    const edit = (messageId: string, lastId = tail.id) => runner.sendUserMessage({
      sessionId: id, content: 'Replacement', edit: { messageId, lastId },
    });
    await assert.rejects(edit(kept.id), /not found/);
    await assert.rejects(edit(old.id, old.id), /changed/);
    assert.equal(store.listMessages(id).length, 6);
    const done = new Promise<void>((resolve, reject) => {
      runner.subscribe(id, event => {
        if (event.type === 'turn_done') resolve();
        if (event.type === 'error') reject(new Error(event.message));
      });
    });
    await edit(old.id);
    await done;
    assert.deepEqual(store.listMessages(id).map(m => m.content),
      ['Kept question', 'Kept reply', 'Replacement', 'Replacement reply']);
    assert.match(prompt, /Kept reply/);
    assert.match(prompt, /original output/);
    assert.doesNotMatch(prompt, /Obsolete|Discarded/);
    store.close();
  });

  it('routes once, streams clean text and hands learning history to a different tutor', async () => {
    const store = new LearningStore(join(tempDir, 'tutor-switch.db'));
    const adapter = createStubAdapter();
    const prompts: string[] = [];
    let live = '';
    adapter.sendTurn = async ({ prompt, emit }) => {
      prompts.push(prompt);
      live = '';
      emit({ type: 'text_delta', delta: 'Les' });
      assert.equal(live, 'Les');
      emit({ type: 'text_delta', delta: 'son' });
      return { stopReason: 'end_turn' };
    };
    const runner = new AgentOrchestrator(store, process.cwd(), [adapter]);
    const { id } = store.createSession({ agentId: 'antigravity', depthConfirmed: true });
    runner.subscribe(id, event => {
      if (event.type === 'text_delta') live += event.delta;
    });
    const run = async () => {
      const done = new Promise<void>((resolve, reject) => {
        const off = runner.subscribe(id, event => {
          if (event.type === 'turn_done' || event.type === 'error') {
            off();
            if (event.type === 'error') reject(new Error(event.message));
            else resolve();
          }
        });
      });
      await runner.sendUserMessage({ sessionId: id, content: 'Teach me Redis' });
      await done;
    };
    await run();
    assert.doesNotMatch(prompts[0], /<feynman>|If Socrates/);
    assert.match(prompts[0], /teach it back/);
    assert.equal(store.getSession(id)?.activeTutorId, 'feynman');
    assert.equal(store.listMessages(id)[1].content, 'Lesson');
    await run();
    assert.doesNotMatch(prompts[1], /<feynman>/);
    store.updateSession(id, { tutorSelection: 'socrates' });
    await run();
    assert.match(prompts[2], /\[FEYNMAN\]: Lesson/);
    assert.match(prompts[2], /Teach primarily by asking/);
    assert.deepEqual(store.listMessages(id).filter(m => m.role === 'assistant').map(m => m.tutorId),
      ['feynman', 'feynman', 'socrates']);
  });

  it('persists sessions and messages in SQLite and restores them across store instances', () => {
    const dbPath = join(tempDir, 'history.db');
    const store1 = new LearningStore(dbPath);
    const session = store1.createSession({
      title: 'Linux Processes',
      topic: 'fork & exec',
      agentId: 'antigravity',
      tutorMode: 'socratic',
    });
    store1.addMessage({
      sessionId: session.id,
      role: 'user',
      content: 'Teach me fork()',
      terminalContext: '$ uname -s\nLinux',
    });
    store1.addMessage({
      sessionId: session.id,
      role: 'assistant',
      content: 'What value does fork() return in the child process?',
      thinking: 'Check baseline intuition.',
    });
    store1.close();

    // Reopen fresh instance to prove persistence
    const store2 = new LearningStore(dbPath);
    const loadedSession = store2.getSession(session.id);
    assert.ok(loadedSession);
    assert.equal(loadedSession.title, 'Linux Processes');
    const msgs = store2.listMessages(session.id);
    assert.equal(msgs.length, 2);
    assert.equal(msgs[0].terminalContext, '$ uname -s\nLinux');
    assert.equal(msgs[1].thinking, 'Check baseline intuition.');
    store2.close();
  });

  it('compresses built assets when the browser accepts gzip', async (t) => {
    const store = new LearningStore(':memory:');
    t.after(() => store.close());
    const staticDir = join(mkdtempSync(join(tempDir, 'web-')), 'dist');
    const script = 'void 0;'.repeat(500);
    const app = createApp({
      store,
      auth: new AuthManager({ token: 'test-token', tokenSource: 'env', requireAuthLocal: false }),
      orchestrator: new AgentOrchestrator(store, process.cwd(), [createStubAdapter()]),
      labDistros: new LabDistroManager(tempDir),
      staticDir,
    });
    // The first web build can finish after the API has started.
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    writeFileSync(join(staticDir, 'assets/main.js'), script);
    const compressed = await app.request('/assets/main.js', {
      headers: { 'accept-encoding': 'gzip' },
    });
    assert.equal(compressed.headers.get('content-encoding'), 'gzip');
    assert.match(compressed.headers.get('vary') ?? '', /Accept-Encoding/i);
    assert.equal(gunzipSync(await compressed.arrayBuffer()).toString(), script);
    const plain = await app.request('/assets/main.js');
    assert.equal(await plain.text(), script);
  });

  it('enforces token authentication for remote/proxied requests and sets COOP/COEP headers', async () => {
    const store = new LearningStore(':memory:');
    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });
    const orchestrator = new AgentOrchestrator(store, process.cwd(), [createStubAdapter()]);
    const app = createApp({
      store,
      auth,
      orchestrator,
      labDistros: new LabDistroManager(tempDir),
    });

    // Localhost works without token by default and has COOP/COEP
    const localRes = await app.request('http://127.0.0.1:3737/api/sessions');
    assert.equal(localRes.status, 200);
    assert.equal(localRes.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(localRes.headers.get('cross-origin-embedder-policy'), 'credentialless');

    // Proxied/remote request without token MUST be rejected with 401
    const remoteBlocked = await app.request('http://127.0.0.1:3737/api/sessions', {
      headers: { 'x-forwarded-for': '203.0.113.42' },
    });
    assert.equal(remoteBlocked.status, 401);

    // Login with wrong token fails
    const badLogin = await app.request('http://127.0.0.1:3737/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.42',
      },
      body: JSON.stringify({ token: 'wrong-token' }),
    });
    assert.equal(badLogin.status, 401);

    // Login with valid token sets HttpOnly cookie and grants access
    const goodLogin = await app.request('http://127.0.0.1:3737/api/auth/login', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.42',
        'x-forwarded-proto': 'https',
      },
      body: JSON.stringify({ token: 'super-secret-test-token-123456' }),
    });
    assert.equal(goodLogin.status, 200);
    const cookie = goodLogin.headers.get('set-cookie');
    assert.ok(cookie && cookie.includes('HttpOnly') && cookie.includes('Secure'));

    const remoteAuthed = await app.request('http://127.0.0.1:3737/api/sessions', {
      headers: {
        'x-forwarded-for': '203.0.113.42',
        cookie: cookie.split(';')[0],
      },
    });
    assert.equal(remoteAuthed.status, 200);

    // APK mirror proxy MUST reject path traversal or non-alpine paths
    const traversal = await app.request('http://127.0.0.1:3737/api/lab/apk/alpine/%2e%2e/%2e%2e/etc/passwd');
    assert.ok(traversal.status === 400 || traversal.status === 404);
    const encodedDots = await app.request('http://127.0.0.1:3737/api/lab/apk/alpine/v3.24/..%252fsecret');
    assert.equal(encodedDots.status, 400);
    const nonAlpine = await app.request('http://127.0.0.1:3737/api/lab/apk/secret/file');
    assert.equal(nonAlpine.status, 400);

    await orchestrator.dispose();
    store.close();
  });

  it('streams assistant events and handles interactive tool approval flow', async () => {
    const store = new LearningStore(':memory:');
    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });
    const orchestrator = new AgentOrchestrator(store, process.cwd(), [createStubAdapter()]);
    const session = store.createSession({ agentId: 'antigravity', tutorMode: 'socratic' });

    const seen: StreamEvent[] = [];
    let resolvedDone: (() => void) | null = null;
    const donePromise = new Promise<void>((r) => {
      resolvedDone = r;
    });

    const unsub = orchestrator.subscribe(session.id, (ev) => {
      seen.push(ev);
      if (ev.type === 'approval_required') {
        orchestrator.resolveApproval(ev.approval.approvalId, 'allow_once');
      }
      if (ev.type === 'turn_done') {
        resolvedDone?.();
      }
    });

    await orchestrator.sendUserMessage({
      sessionId: session.id,
      content: 'TRIGGER_APPROVAL test',
    });

    await donePromise;
    unsub();

    assert.ok(seen.some((e) => e.type === 'thinking_delta'));
    assert.ok(seen.some((e) => e.type === 'approval_required'));
    assert.ok(seen.some((e) => e.type === 'approval_resolved' && e.decision === 'allow_once'));
    assert.ok(seen.some((e) => e.type === 'text_delta' && e.delta.includes('allow_once')));

    const saved = store.listMessages(session.id);
    assert.equal(saved.length, 2);
    assert.equal(saved[1].content, 'Approval decision: allow_once');

    await orchestrator.dispose();
    store.close();
  });

  it('speaks the codex app-server JSON-RPC lifecycle including bidirectional approval', async () => {
    const fakeCodexPath = join(tempDir, 'fake-codex');
    writeFileSync(
      fakeCodexPath,
      `#!/usr/bin/env node
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
function send(obj) { process.stdout.write(JSON.stringify(obj) + '\\n'); }
let pendingThreadId = null;
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { serverInfo: { name: 'fake-codex', version: '0.1.0' } } });
  } else if (msg.method === 'model/list') {
    const result = msg.params.cursor
      ? { data: [{ id: 'second', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'high' }] }] }
      : { data: [{ id: 'first' }, { id: 'hidden', hidden: true }], nextCursor: 'next' };
    send({ id: msg.id, result });
  } else if (msg.method === 'thread/start') {
    send({ id: msg.id, result: { thread: { id: 'thr_123' } } });
  } else if (msg.method === 'turn/start') {
    pendingThreadId = msg.params.threadId;
    send({ id: msg.id, result: { turn: { id: 'turn_1' } } });
    send({ method: 'item/reasoning/textDelta', params: { threadId: pendingThreadId, delta: 'Checking student...' } });
    send({ id: 99, method: 'item/commandExecution/requestApproval', params: { threadId: pendingThreadId, itemId: 'cmd_1', command: 'ls -la', reason: 'Inspect lab' } });
  } else if (msg.id === 99 && msg.result) {
    send({ method: 'item/agentMessage/delta', params: { threadId: pendingThreadId, delta: 'Codex saw: ' + msg.result.decision } });
    send({ method: 'turn/completed', params: { threadId: pendingThreadId, turn: { id: 'turn_1', status: 'completed' } } });
  }
});
`,
      { mode: 0o755 },
    );
    chmodSync(fakeCodexPath, 0o755);

    const adapter = new CodexAppServerAdapter(fakeCodexPath);
    const catalog = await adapter.probeModels(tempDir);
    assert.deepEqual(catalog.models.map((m) => m.id), ['first', 'second']);
    assert.equal(catalog.defaultModelId, 'second');
    assert.equal(catalog.effortOptions[0].id, 'high');
    assert.deepEqual((await adapter.describe()).models, catalog.models);
    const started = await adapter.startSession({ cwd: tempDir });
    assert.equal(started.remoteSessionId, 'thr_123');

    const deltas: string[] = [];
    const thoughts: string[] = [];
    let approvalCommand: string | undefined;

    const result = await adapter.sendTurn({
      remoteSessionId: started.remoteSessionId,
      prompt: 'Teach me Linux pipes',
      emit: (ev) => {
        if (ev.type === 'text_delta') deltas.push(ev.delta);
        if (ev.type === 'thinking_delta') thoughts.push(ev.delta);
      },
      requestApproval: async (req) => {
        approvalCommand = req.command;
        return 'accept';
      },
    });

    assert.equal(result.stopReason, 'completed');
    assert.equal(approvalCommand, 'ls -la');
    assert.equal(thoughts.join(''), 'Checking student...');
    assert.equal(deltas.join(''), 'Codex saw: accept');

    await adapter.dispose();
  });

  it('parses bilingual Skill Maps, persists them to SQLite, and recovers in-flight SSE state', async () => {
    const sample = [
      '主题：Git 内部原理                          总进度: ██████░░░░ 58%',
      '-----------------------------------------------------------------',
      '工作区与暂存区        [████████░░]  4/5  * 独立掌握',
      '对象模型 (blob/tree)  [██████░░░░]  3/5  <- 当前重点',
      '分支与 rebase         [██░░░░░░░░]  1/5',
      '-----------------------------------------------------------------',
    ].join('\n');

    const parsed = parseSkillMapFromMarkdown(sample);
    assert.ok(parsed);
    assert.equal(parsed.topic, 'Git 内部原理');
    assert.equal(parsed.overallPercent, 58);
    assert.equal(parsed.skills.length, 3);
    assert.equal(parsed.skills[1].isFocus, true);
    assert.equal(parsed.skills[1].level, 3);

    const store = new LearningStore(':memory:');
    let releaseTurn: (() => void) | null = null;
    const gate = new Promise<void>((r) => {
      releaseTurn = r;
    });

    const slowAdapter: AgentAdapter = {
      id: 'antigravity',
      async describe() {
        return {
          id: 'antigravity',
          name: 'Slow Stub',
          protocol: 'acp',
          command: 'stub',
          installed: true,
          verifiedOnHost: true,
          status: 'connected',
          models: [
            {
              id: 'm1',
              name: 'Model One',
              providerId: 'stub',
              providerName: 'Stub',
              displayName: 'Model One',
            },
          ],
          effortOptions: [],
        };
      },
      async probeModels() {
        return {
          models: [
            {
              id: 'm1',
              name: 'Model One',
              providerId: 'stub',
              providerName: 'Stub',
              displayName: 'Model One',
            },
          ],
          defaultModelId: 'm1',
          effortOptions: [],
        };
      },
      async startSession() {
        return {
          remoteSessionId: 'r-slow',
          models: [
            {
              id: 'm1',
              name: 'Model One',
              providerId: 'stub',
              providerName: 'Stub',
              displayName: 'Model One',
            },
          ],
          currentModelId: 'm1',
          resumed: false,
        };
      },
      async sendTurn(opts) {
        opts.emit({ type: 'text_delta', delta: 'Partial stream...\n' });
        await gate;
        opts.emit({ type: 'text_delta', delta: sample });
        return { stopReason: 'end_turn' };
      },
      async cancelTurn() {},
      async dispose() {},
    };

    const orchestrator = new AgentOrchestrator(store, process.cwd(), [slowAdapter]);
    const probed = await orchestrator.probeAgent('antigravity');
    assert.equal(probed.agent.models.length, 1);

    const session = store.createSession({ agentId: 'antigravity', tutorMode: 'socratic' });
    await orchestrator.sendUserMessage({ sessionId: session.id, content: 'show progress' });
    await new Promise((r) => setTimeout(r, 40));

    // Mid-turn reconnect MUST receive a turn_snapshot with the partial content!
    const active = orchestrator.getActiveTurn(session.id);
    assert.ok(active);
    assert.ok(active.content.includes('Partial stream...'));

    const replayed: StreamEvent[] = [];
    let doneResolve: (() => void) | null = null;
    const donePromise = new Promise<void>((r) => {
      doneResolve = r;
    });
    const unsub = orchestrator.subscribe(session.id, (ev) => {
      replayed.push(ev);
      if (ev.type === 'turn_done') doneResolve?.();
    });

    assert.ok(replayed.some((e) => e.type === 'turn_snapshot' && e.snapshot.content.includes('Partial stream...')));

    releaseTurn!();
    await donePromise;
    unsub();

    assert.ok(replayed.some((e) => e.type === 'skill_map' && e.skillMap.overallPercent === 58));
    const reloaded = store.getSession(session.id);
    assert.equal(reloaded?.skillMap?.overallPercent, 58);
    assert.equal(reloaded?.skillMap?.skills.length, 3);

    await orchestrator.dispose();
    store.close();
  });

  it('pinning: parses only the latest skill map without duplicate skills and exports localized safe Markdown', () => {
    const multiMap = [
      '主题：Git 基础   总进度: ██░░░░░░░░ 20%',
      '暂存区 [██░░░░░░░░] 1/5',
      '对象模型 [██░░░░░░░░] 1/5',
      '',
      '主题：Git 进阶 | 分支   总进度: ████████░░ 80%',
      '暂存区 [████████░░] 4/5 * 独立掌握',
      '对象模型 [████████░░] 4/5 <- 当前重点：理解 tree 与 blob',
    ].join('\n');

    const latest = parseSkillMapFromMarkdown(multiMap, 'zh');
    assert.ok(latest);
    assert.equal(latest.topic, 'Git 进阶 | 分支');
    assert.equal(latest.overallPercent, 80);
    assert.equal(latest.skills.length, 2);
    assert.equal(latest.skills[1].isFocus, true);
    assert.equal(latest.skills[1].note, '理解 tree 与 blob');

    const zhMd = buildMarkdownExport(
      {
        id: 's1',
        title: 'Git 笔记',
        topic: 'Git',
        agentId: 'antigravity',
        modelId: 'm1',
        reasoningEffort: 'high',
        thinkingEnabled: true,
        remoteSessionId: null,
        tutorMode: 'socratic',
        tutorSelection: 'socrates', activeTutorId: 'socrates',
        learningDepth: 'medium',
        depthConfirmed: true,
        skillMap: latest,
        createdAt: 1,
        updatedAt: 2,
      },
      [
        {
          id: 'm1',
          sessionId: 's1',
          role: 'user',
          content: '测试导出',
          terminalContext: 'echo ```nested```',
          createdAt: 1,
        },
      ],
      'zh',
    );
    assert.ok(zhMd.includes('## 技能掌握图谱'));
    assert.ok(zhMd.includes('### 学习者'));
    assert.ok(zhMd.includes('````text'));
    assert.ok(zhMd.includes('当前重点 · 理解 tree 与 blob'));
  });

  it('pinning: coalesces concurrent AcpAgentAdapter.probeModels calls into a single session/new', async () => {
    const fakeAcpPath = join(tempDir, 'fake-acp-probe');
    const counterPath = join(tempDir, 'probe-count.txt');
    writeFileSync(
      fakeAcpPath,
      `#!/usr/bin/env node
const fs = require('node:fs');
const readline = require('node:readline');
const rl = readline.createInterface({ input: process.stdin });
function send(obj) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\\n'); }
rl.on('line', (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') {
    send({ id: msg.id, result: { protocolVersion: 1, agentInfo: { name: 'FakeACP', version: '1.0' } } });
  } else if (msg.method === 'session/new') {
    fs.appendFileSync(${JSON.stringify(counterPath)}, '1');
    setTimeout(() => {
      send({
        id: msg.id,
        result: {
          sessionId: 'probe-ses-1',
          models: {
            currentModelId: 'fast-model',
            availableModels: [
              { modelId: 'other-model', name: 'Other' },
              { modelId: 'fast-model', name: 'Fast' },
            ],
          },
        },
      });
    }, 40);
  } else if (msg.method === 'session/close') {
    send({ id: msg.id, result: {} });
  }
});
`,
      { mode: 0o755 },
    );
    chmodSync(fakeAcpPath, 0o755);

    const adapter = new AcpAgentAdapter({
      id: 'antigravity',
      name: 'FakeACP',
      command: fakeAcpPath,
      args: [],
      verifiedOnHost: false,
    });

    const [r1, r2, r3] = await Promise.all([
      adapter.probeModels(tempDir),
      adapter.probeModels(tempDir),
      adapter.probeModels(tempDir),
    ]);

    assert.equal(r1.defaultModelId, 'fast-model');
    assert.equal(r2.models.length, 2);
    assert.equal(r3.models.length, 2);

    const { readFileSync } = await import('node:fs');
    await adapter.probeModels(tempDir, 'fast-model');
    assert.equal(readFileSync(counterPath, 'utf8'), '1');
    await adapter.probeModels(tempDir, 'fast-model', true);
    assert.equal(readFileSync(counterPath, 'utf8'), '11');
    await adapter.probeModels(tempDir, null, true);
    assert.equal(readFileSync(counterPath, 'utf8'), '111');

    await adapter.dispose();
  });

  it('parses AI lab-setup blocks safely, rejects invalid package names, and persists reasoningEffort', () => {
    const reply = [
      '我们先准备一个轻量网络实验环境。',
      '```lab-setup',
      JSON.stringify({
        packages: ['curl', 'bind-tools', 'evil; rm -rf /', 'jq'],
        commands: ['mkdir -p ~/sandbox/net'],
        note: 'Networking tools',
      }),
      '```',
      '请问执行 `dig example.com` 之前，你觉得它会先查本地缓存还是直接连根服务器？',
    ].join('\n');

    const plan = parseLabSetupPlan(reply);
    assert.ok(plan);
    assert.deepEqual(plan.packages, ['curl', 'bind-tools', 'jq']);
    assert.deepEqual(plan.commands, ['mkdir -p ~/sandbox/net']);
    assert.equal(plan.note, 'Networking tools');

    const cleaned = stripLabSetupBlocks(reply);
    assert.ok(!cleaned.includes('lab-setup'));
    assert.ok(cleaned.includes('dig example.com'));

    // Verify reasoningEffort & thinkingEnabled persistence in SQLite
    const store = new LearningStore(':memory:');
    const created = store.createSession({
      agentId: 'antigravity',
      modelId: 'gemini-4-neon',
      reasoningEffort: 'xhigh',
      thinkingEnabled: false,
    });
    assert.equal(created.reasoningEffort, 'xhigh');
    assert.equal(created.thinkingEnabled, false);

    const updated = store.updateSession(created.id, {
      reasoningEffort: 'low',
      thinkingEnabled: true,
    });
    assert.equal(updated?.reasoningEffort, 'low');
    assert.equal(updated?.thinkingEnabled, true);

    // Switching agents resets modelId and reasoningEffort
    const switched = store.updateSession(created.id, { agentId: 'opencode' });
    assert.equal(switched?.agentId, 'opencode');
    assert.equal(switched?.reasoningEffort, null);
    store.close();
  });

  it('runs isolated background repair via /api/lab/repair without touching main session messages', async () => {
    const store = new LearningStore(':memory:');
    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });
    let helperDisposed = false;
    const repairFactory = (): AgentAdapter => ({
      id: 'antigravity',
      async describe() {
        return {
          id: 'antigravity',
          name: 'Helper Subprocess',
          protocol: 'acp',
          command: 'stub',
          installed: true,
          verifiedOnHost: true,
          status: 'connected',
          models: [],
          effortOptions: [],
        };
      },
      async startSession() {
        return { remoteSessionId: 'ephemeral-1', models: [], resumed: false };
      },
      async sendTurn(opts) {
        opts.emit({
          type: 'text_delta',
          delta: JSON.stringify({
            diagnosis: 'gcc 解压占用过大导致虚拟磁盘空间不足 (ENOSPC)',
            impact: '暂时无法使用 gcc 编译 C 程序，但可继续苏格拉底问答或使用更轻量的 tcc。',
            suggestion: '改用轻量编译器 tcc，或点击重置终端磁盘。',
            canRetry: true,
            retryPlan: { packages: ['tcc', 'musl-dev'], note: '改用轻量 tcc' },
          }),
        });
        return { stopReason: 'end_turn' };
      },
      async cancelTurn() {},
      async dispose() {
        helperDisposed = true;
      },
    });

    const orchestrator = new AgentOrchestrator(
      store,
      process.cwd(),
      [createStubAdapter()],
      repairFactory,
    );
    const app = createApp({
      store,
      auth,
      orchestrator,
      labDistros: new LabDistroManager(tempDir),
    });

    const ses = store.createSession({ agentId: 'antigravity', tutorMode: 'socratic' });
    const res = await app.request('http://127.0.0.1:3737/api/lab/repair', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentId: 'antigravity',
        locale: 'zh',
        failed: {
          ok: false,
          plan: { packages: ['gcc', 'gdb', 'musl-dev'] },
          exitCode: 1,
          stderr: 'No space left on device',
        },
      }),
    });

    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      repair: {
        diagnosis: string;
        impact: string;
        canRetry: boolean;
        retryPlan: { packages: string[] } | null;
      };
    };
    assert.equal(helperDisposed, true);
    assert.equal(body.repair.canRetry, true);
    assert.deepEqual(body.repair.retryPlan?.packages, ['tcc', 'musl-dev']);
    assert.ok(body.repair.impact.includes('C 程序'));
    // Main session messages must remain completely untouched (0 messages)!
    assert.equal(store.listMessages(ses.id).length, 0);

    await orchestrator.dispose();
    store.close();
  });

  it('derives safe per-session ~/labs/<slug> workspace paths and includes them in Tutor prompts', () => {
    assert.equal(
      getSessionWorkspaceDir('38ca1a74-9855-4feb-8769-6b1b5d82f779'),
      '~/labs/38ca1a74-985',
    );
    assert.equal(getSessionWorkspaceDir(null), '~/labs/scratch');
    assert.equal(getSessionWorkspaceDir('../../etc/passwd'), '~/labs/etcpasswd');

    const prompt = formatTurnPrompt({
      userText: 'Start Git lab',
      tutorMode: 'socratic',
      locale: 'zh',
      includeSystemPreamble: true,
      labEnv: {
        distro: 'alpine',
        ready: true,
        installedTools: ['git'],
        apkMirrorReady: true,
        workspaceDir: '~/labs/38ca1a74-985',
        diskFreeText: '52M free (35% used)',
      },
    });
    assert.ok(prompt.includes('workspace_dir=~/labs/38ca1a74-985'));
    assert.ok(prompt.includes('disk_free=52M free (35% used)'));
  });

  it('falls back from retired profile presets without changing saved depth', () => {
    const path = join(tempDir, 'legacy-profile.db');
    const store = new LearningStore(path);
    const defaults = store.getUserProfile();
    assert.equal(defaults.learnerRole, 'career_switch');
    assert.equal(defaults.tutorStyle, 'concise');
    store.saveUserProfile({});
    const db = new DatabaseSync(path);
    db.prepare("UPDATE settings SET value_json = ? WHERE key = 'user_profile'").run(
      JSON.stringify({ learnerRole: 'university', tutorStyle: 'plain', defaultDepth: 'deep' }),
    );
    db.close();
    const profile = store.getUserProfile();
    assert.equal(profile.learnerRole, defaults.learnerRole);
    assert.equal(profile.tutorStyle, defaults.tutorStyle);
    assert.equal(profile.defaultDepth, 'deep');
    store.close();
  });

  it('persists UserProfile and session depth in SQLite, validates /api/profile, and injects live learning context', async () => {
    const dbPath = join(tempDir, 'profile-depth.db');
    const store1 = new LearningStore(dbPath);
    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });

    const capturedPrompts: string[] = [];
    const capturingAdapter: AgentAdapter = {
      ...createStubAdapter(),
      async sendTurn(opts) {
        capturedPrompts.push(opts.prompt);
        if (capturedPrompts.length === 1) {
          opts.emit({
            type: 'text_delta',
            delta:
              '破冰速览\n\n```depth-picker\n{"concept":"TLS 证书链","defaultDepth":"deep"}\n```',
          });
        } else {
          opts.emit({ type: 'text_delta', delta: '第一道苏格拉底追问？' });
        }
        return { stopReason: 'end_turn' };
      },
    };

    const orchestrator = new AgentOrchestrator(store1, process.cwd(), [capturingAdapter]);
    const app = createApp({
      store: store1,
      auth,
      orchestrator,
      labDistros: new LabDistroManager(tempDir),
    });

    // Reject invalid profile enums
    const invalidRes = await app.request('http://127.0.0.1:3737/api/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learnerRole: 'astronaut' }),
    });
    assert.equal(invalidRes.status, 400);

    // Save valid profile + AI persona + default depth
    const putRes = await app.request('http://127.0.0.1:3737/api/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        learnerRole: 'engineer',
        learnerBackground: '8年后端经验，熟悉 Go/Linux',
        tutorStyle: 'concise',
        tutorStyleNote: '直接切入机制和边界反例',
        defaultDepth: 'deep',
      }),
    });
    assert.equal(putRes.status, 200);

    for (const learnerRole of ['career_switch', 'engineer']) {
      for (const tutorStyle of ['vivid', 'concise']) {
        const response = await app.request('http://127.0.0.1:3737/api/profile', {
          method: 'PUT',
          body: JSON.stringify({ learnerRole, tutorStyle }),
        });
        assert.equal(response.status, 200);
        const saved = store1.getUserProfile();
        assert.equal(saved.learnerRole, learnerRole);
        assert.equal(saved.tutorStyle, tutorStyle);
        assert.equal(saved.defaultDepth, 'deep');
      }
    }

    // Newly created session inherits defaultDepth from profile
    const createRes = await app.request('http://127.0.0.1:3737/api/sessions', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'TLS 证书链', topic: 'TLS 证书链', agentId: 'antigravity', tutorSelection: 'socrates' }),
    });
    assert.equal(createRes.status, 201);
    const { session } = (await createRes.json()) as {
      session: { id: string; learningDepth: string; depthConfirmed: boolean };
    };
    assert.equal(session.learningDepth, 'deep');
    assert.equal(session.depthConfirmed, false);

    // Turn 1: concept entry triggers Stage 0 intro context
    const turn1 = await app.request(`http://127.0.0.1:3737/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        content: '我想学习一个聚焦概念：TLS 证书链',
        isConceptEntry: true,
        locale: 'zh',
      }),
    });
    assert.equal(turn1.status, 202);
    // Wait briefly for stub turn to settle
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(capturedPrompts.length, 1);
    assert.ok(capturedPrompts[0].includes('stage=awaiting_concept_intro'));
    assert.ok(capturedPrompts[0].includes('concept_entry=true'));
    assert.ok(capturedPrompts[0].includes('default_depth=deep'));
    assert.ok(!capturedPrompts[0].includes('8年后端经验'));
    assert.ok(!capturedPrompts[0].includes('直接切入机制和边界反例'));

    // Turn 2: direct reply without clicking depth card automatically confirms depth & enters qa_turn=1
    const turn2 = await app.request(`http://127.0.0.1:3737/api/sessions/${session.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '按默认深度开始吧', locale: 'zh' }),
    });
    assert.equal(turn2.status, 202);
    await new Promise((r) => setTimeout(r, 30));

    assert.equal(capturedPrompts.length, 2);
    assert.ok(capturedPrompts[1].includes('stage=socratic_qa'));
    assert.ok(capturedPrompts[1].includes('depth=deep'));
    assert.ok(capturedPrompts[1].includes('qa_turn=1 / target 8-12'));

    const reloadedSession = store1.getSession(session.id);
    assert.equal(reloadedSession?.depthConfirmed, true);

    await orchestrator.dispose();
    store1.close();

    // Reopen SQLite file to verify profile persistence
    const store2 = new LearningStore(dbPath);
    const restoredProfile = store2.getUserProfile();
    assert.equal(restoredProfile.learnerRole, 'engineer');
    assert.equal(restoredProfile.tutorStyle, 'concise');
    assert.equal(restoredProfile.defaultDepth, 'deep');
    assert.equal(restoredProfile.learnerBackground, '8年后端经验，熟悉 Go/Linux');
    store2.close();
  });

  it('refreshes atomic starter topics via isolated AI subprocess (/api/topics/refresh) and handles invalid JSON safely', async () => {
    const store = new LearningStore(':memory:');
    store.saveUserProfile({
      learnerRole: 'career_switch',
      learnerBackground: '喜欢玩积木和科普',
      tutorStyle: 'vivid',
      defaultDepth: 'shallow',
    });
    store.createSession({ title: 'TCP 三次握手', topic: 'TCP 三次握手', agentId: 'antigravity' });

    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });

    let seenPrompt = '';
    let returnBadJson = false;
    let helperDisposed = false;

    const topicFactory = (): AgentAdapter => ({
      id: 'antigravity',
      async describe() {
        return {
          id: 'antigravity',
          name: 'Topic Helper',
          protocol: 'acp',
          command: 'stub',
          installed: true,
          verifiedOnHost: true,
          status: 'connected',
          models: [],
          effortOptions: [],
        };
      },
      async startSession() {
        return { remoteSessionId: 'topic-ephemeral-1', models: [], resumed: false };
      },
      async sendTurn(opts) {
        seenPrompt = opts.prompt;
        if (returnBadJson) {
          opts.emit({ type: 'text_delta', delta: 'not valid json at all' });
        } else {
          opts.emit({
            type: 'text_delta',
            delta:
              '```json\n[{"id":"dns-cache","tag":"网络","title":"DNS 本地缓存机制","description":"理解为什么第二次打开网页更快","prompt":"我想学习一个聚焦概念：DNS 本地缓存机制。"},{"id":"dns-cache-dup","tag":"网络","title":"DNS 本地缓存机制","description":"duplicate should be deduped","prompt":"dup"}]\n```',
          });
        }
        return { stopReason: 'end_turn' };
      },
      async cancelTurn() {},
      async dispose() {
        helperDisposed = true;
      },
    });

    const orchestrator = new AgentOrchestrator(
      store,
      process.cwd(),
      [createStubAdapter()],
      topicFactory,
    );
    const app = createApp({
      store,
      auth,
      orchestrator,
      labDistros: new LabDistroManager(tempDir),
    });

    const okRes = await app.request('http://127.0.0.1:3737/api/topics/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        agentId: 'antigravity',
        locale: 'zh',
        excludeTitles: ['TLS 证书链'],
        focusDomain: '网络协议',
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as { topics: Array<{ title: string; tag: string }> };
    assert.equal(helperDisposed, true);
    assert.equal(okBody.topics.length, 1);
    assert.equal(okBody.topics[0].title, 'DNS 本地缓存机制');
    assert.ok(seenPrompt.includes('自学 / 转行新手'));
    assert.ok(seenPrompt.includes('网络协议'));
    assert.ok(seenPrompt.includes('TLS 证书链'));
    assert.ok(seenPrompt.includes('TCP 三次握手'));

    returnBadJson = true;
    const badRes = await app.request('http://127.0.0.1:3737/api/topics/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentId: 'antigravity', locale: 'zh' }),
    });
    assert.equal(badRes.status, 502);

    await orchestrator.dispose();
    store.close();
  });

  it('parses depth-picker and next-concepts blocks tolerantly and cleans exported Markdown notes', () => {
    // Partial depth-picker auto-fills all 3 depth levels & handles trailing comma
    const depthSpec = parseDepthPickerSpec(
      '{"concept":"TLS 证书链","defaultDepth":"shallow","options":[{"id":"shallow","label":"快速入门",},]}',
      'zh',
      'medium',
    );
    assert.ok(depthSpec);
    assert.equal(depthSpec.concept, 'TLS 证书链');
    assert.equal(depthSpec.defaultDepth, 'shallow');
    assert.equal(depthSpec.options.length, 3);
    assert.equal(depthSpec.options[0].label, '快速入门');
    assert.equal(depthSpec.options[1].id, 'medium');
    assert.equal(depthSpec.options[2].id, 'deep');

    // next-concepts deduplicates and fills defaults
    const nextSpec = parseNextConceptsSpec(
      '{"summary":"干得不错","concepts":[{"title":"TLS 1.3 握手","tag":"进阶","reason":"看完整握手"},{"title":"TLS 1.3 握手","tag":"重复"}]}',
      'zh',
    );
    assert.ok(nextSpec);
    assert.equal(nextSpec.concepts.length, 1);
    assert.ok(nextSpec.concepts[0].prompt.includes('TLS 1.3 握手'));

    // Markdown export hides raw depth-picker JSON and formats next-concepts cleanly
    const exported = buildMarkdownExport(
      {
        id: 's-exp',
        title: 'TLS 证书链',
        topic: 'TLS 证书链',
        agentId: 'antigravity',
        modelId: 'm1',
        reasoningEffort: null,
        thinkingEnabled: true,
        remoteSessionId: null,
        tutorMode: 'socratic',
        tutorSelection: 'socrates', activeTutorId: 'socrates',
        learningDepth: 'shallow',
        depthConfirmed: true,
        createdAt: 1,
        updatedAt: 2,
      },
      [
        {
          id: 'm-1',
          sessionId: 's-exp',
          role: 'assistant',
          content:
            '这是破冰介绍。\n\n```depth-picker\n{"concept":"TLS"}\n```\n\n```next-concepts\n{"concepts":[{"title":"TLS 1.3 握手","tag":"进阶","reason":"串联实战"}]}\n```',
          createdAt: 1,
        },
      ],
      'zh',
    );
    assert.ok(!exported.includes('depth-picker'));
    assert.ok(exported.includes('理解深度'));
    assert.ok(exported.includes('简单了解'));
    assert.ok(exported.includes('**TLS 1.3 握手** (进阶) — 串联实战'));
  });

  it('pinning: review fixes — Turn-1 depth guidance, retry after Turn-1 failure, empty depth validation, unique non-ASCII topic IDs, and glued-fence export', async () => {
    const store = new LearningStore(':memory:');
    const auth = new AuthManager({
      token: 'super-secret-test-token-123456',
      tokenSource: 'env',
      requireAuthLocal: false,
    });

    const prompts: string[] = [];
    let shouldFail = true;
    const flakyAdapter: AgentAdapter = {
      ...createStubAdapter(),
      async sendTurn(opts) {
        prompts.push(opts.prompt);
        if (shouldFail) {
          shouldFail = false;
          throw new Error('transient network error');
        }
        opts.emit({ type: 'text_delta', delta: 'Recovered intro' });
        return { stopReason: 'end_turn' };
      },
    };

    const topicCollisionFactory = (): AgentAdapter => ({
      ...createStubAdapter(),
      async sendTurn(opts) {
        opts.emit({
          type: 'text_delta',
          delta: JSON.stringify([
            { id: '主题一', tag: '网络', title: '概念 A', description: 'desc A', prompt: 'pA' },
            { id: '主题二', tag: '网络', title: '概念 B', description: 'desc B', prompt: 'pB' },
            { id: 'same-id', tag: '安全', title: '概念 C', description: 'desc C', prompt: 'pC' },
            { id: 'same-id', tag: '安全', title: '概念 D', description: 'desc D', prompt: 'pD' },
          ]),
        });
        return { stopReason: 'end_turn' };
      },
    });

    const orchestrator = new AgentOrchestrator(
      store,
      process.cwd(),
      [flakyAdapter],
      topicCollisionFactory,
    );
    const app = createApp({
      store,
      auth,
      orchestrator,
      labDistros: new LabDistroManager(tempDir),
    });

    const ses = store.createSession({ title: 'Test', agentId: 'antigravity', tutorMode: 'socratic' });

    // 1. Empty string learningDepth must return 400
    const badPatch = await app.request(`http://127.0.0.1:3737/api/sessions/${ses.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ learningDepth: '' }),
    });
    assert.equal(badPatch.status, 400);

    // 2. Failed Turn 1 must NOT lock depthConfirmed, and retry must still carry Stage 0 + depth guidance
    await app.request(`http://127.0.0.1:3737/api/sessions/${ses.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '帮我排查 nginx 502', locale: 'zh' }),
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(store.getSession(ses.id)?.depthConfirmed, false);
    assert.ok(prompts[0].includes('stage=awaiting_concept_intro'));
    assert.ok(prompts[0].includes('depth=medium ('));

    // Retry after failed Turn 1
    await app.request(`http://127.0.0.1:3737/api/sessions/${ses.id}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: '帮我排查 nginx 502', locale: 'zh' }),
    });
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(store.getSession(ses.id)?.depthConfirmed, false);
    assert.ok(prompts[1].includes('stage=awaiting_concept_intro'));

    // 3. Non-ASCII and duplicate topic IDs must be sanitized and deduplicated
    const topicsRes = await app.request('http://127.0.0.1:3737/api/topics/refresh', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ agentId: 'antigravity', locale: 'zh' }),
    });
    assert.equal(topicsRes.status, 200);
    const { topics } = (await topicsRes.json()) as { topics: Array<{ id: string }> };
    assert.equal(topics.length, 4);
    const idSet = new Set(topics.map((t) => t.id));
    assert.equal(idSet.size, 4);
    for (const id of idSet) {
      assert.ok(!/^-+$/.test(id), `Topic id should not be all dashes: ${id}`);
    }

    // 4. Glued single-line depth-picker and next-concepts must be cleaned in Markdown export
    const gluedExport = buildMarkdownExport(
      ses,
      [
        {
          id: 'm-glued',
          sessionId: ses.id,
          role: 'assistant',
          content:
            '概览：```depth-picker {"concept":"TLS"}\n```总结：```next-concepts {"concepts":[{"title":"HTTP/3","tag":"进阶","reason":"QUIC"}]}\n```',
          createdAt: 1,
        },
      ],
      'zh',
    );
    assert.ok(!gluedExport.includes('depth-picker'));
    assert.ok(!gluedExport.includes('next-concepts'));
    assert.ok(gluedExport.includes('**HTTP/3** (进阶) — QUIC'));

    await orchestrator.dispose();
    store.close();
  });
});
