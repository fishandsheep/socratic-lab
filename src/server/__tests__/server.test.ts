import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
  parseLabSetupPlan,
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
    assert.equal(readFileSync(counterPath, 'utf8'), '1');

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
});
