import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type {
  AgentId,
  LabEnvironmentState,
  LabSetupResult,
  LearnerRolePreset,
  LearningDepth,
  Locale,
  StreamEvent,
  TutorMode,
  TutorStylePreset,
  UserProfileInput,
} from '../shared/types.js';
import {
  VALID_LEARNER_ROLES,
  VALID_LEARNING_DEPTHS,
  VALID_TUTOR_STYLES,
} from '../shared/socratic.js';
import {
  AuthManager,
  getClientAddress,
  securityHeadersMiddleware,
} from './auth.js';
import type { LearningStore } from './db.js';
import type { AgentOrchestrator } from './agents/registry.js';
import { LabDistroManager, type SupportedDistro } from './lab.js';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const VALID_AGENTS = new Set<AgentId>(['antigravity', 'opencode', 'codex']);
const VALID_MODES = new Set<TutorMode>(['socratic', 'direct']);
const VALID_DEPTH_SET = new Set<LearningDepth>(VALID_LEARNING_DEPTHS);
const VALID_ROLE_SET = new Set<LearnerRolePreset>(VALID_LEARNER_ROLES);
const VALID_STYLE_SET = new Set<TutorStylePreset>(VALID_TUTOR_STYLES);

export interface AppDependencies {
  store: LearningStore;
  auth: AuthManager;
  orchestrator: AgentOrchestrator;
  labDistros: LabDistroManager;
  staticDir?: string;
}

export function createApp(deps: AppDependencies): Hono {
  const { store, auth, orchestrator, labDistros, staticDir } = deps;
  const app = new Hono();

  app.use('*', securityHeadersMiddleware());

  // Public health endpoint (no sensitive info)
  app.get('/api/health', (c) => {
    return c.json({ ok: true, service: 'socratic-lab', timestamp: Date.now() });
  });

  // Auth status & login/logout endpoints
  app.get('/api/auth/status', (c) => {
    return c.json(auth.getStatus(c));
  });

  app.post('/api/auth/login', async (c) => {
    const clientKey =
      c.req.header('cf-connecting-ip') ||
      c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ||
      getClientAddress(c);

    const rate = auth.checkRateLimit(clientKey);
    if (!rate.allowed) {
      return c.json(
        {
          error: 'Too many login attempts',
          retryAfterSec: rate.retryAfterSec,
        },
        429,
      );
    }

    const body = (await c.req.json().catch(() => ({}))) as { token?: string };
    if (!body.token || !auth.verifyToken(body.token)) {
      auth.recordFailedAttempt(clientKey);
      return c.json({ error: 'Invalid access token' }, 401);
    }

    auth.clearAttempts(clientKey);
    auth.issueSessionCookie(c);
    return c.json({ ok: true, status: auth.getStatus(c) });
  });

  app.post('/api/auth/logout', (c) => {
    auth.clearSessionCookie(c);
    return c.json({ ok: true });
  });

  // Protect all other API routes
  const api = new Hono();
  api.use('*', auth.middleware());

  api.get('/agents', async (c) => {
    const agents = await orchestrator.listAgents();
    return c.json({ agents });
  });

  api.post('/agents/:id/probe', async (c) => {
    const id = c.req.param('id') as AgentId;
    if (!VALID_AGENTS.has(id)) {
      return c.json({ error: 'Invalid agent id' }, 400);
    }
    const body = (await c.req.json().catch(() => ({}))) as { modelId?: string | null };
    try {
      const result = await orchestrator.probeAgent(id, body.modelId ?? null);
      return c.json(result);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
  });

  api.get('/profile', (c) => {
    return c.json({ profile: store.getUserProfile() });
  });

  api.put('/profile', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<UserProfileInput>;

    if (body.learnerRole !== undefined && !VALID_ROLE_SET.has(body.learnerRole)) {
      return c.json({ error: 'Invalid learnerRole' }, 400);
    }
    if (body.tutorStyle !== undefined && !VALID_STYLE_SET.has(body.tutorStyle)) {
      return c.json({ error: 'Invalid tutorStyle' }, 400);
    }
    if (body.defaultDepth !== undefined && !VALID_DEPTH_SET.has(body.defaultDepth)) {
      return c.json({ error: 'Invalid defaultDepth' }, 400);
    }

    const profile = store.saveUserProfile({
      learnerRole: body.learnerRole,
      learnerBackground: body.learnerBackground,
      tutorStyle: body.tutorStyle,
      tutorStyleNote: body.tutorStyleNote,
      defaultDepth: body.defaultDepth,
    });
    return c.json({ profile });
  });

  api.post('/topics/refresh', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      agentId?: AgentId;
      modelId?: string | null;
      locale?: Locale;
      excludeTitles?: string[];
      focusDomain?: string | null;
    };

    const agentId: AgentId =
      body.agentId && VALID_AGENTS.has(body.agentId) ? body.agentId : 'antigravity';
    const locale: Locale = body.locale === 'en' ? 'en' : 'zh';
    const excludeTitles = Array.isArray(body.excludeTitles)
      ? body.excludeTitles
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 24)
      : [];

    try {
      const topics = await orchestrator.suggestStarterTopics({
        agentId,
        modelId: body.modelId ?? null,
        locale,
        excludeTitles,
        focusDomain: typeof body.focusDomain === 'string' ? body.focusDomain : null,
      });
      return c.json({ topics });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
  });

  api.get('/sessions', (c) => {
    const sessions = store.listSessions();
    return c.json({ sessions });
  });

  api.post('/sessions', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      topic?: string;
      agentId?: AgentId;
      modelId?: string | null;
      reasoningEffort?: string | null;
      thinkingEnabled?: boolean;
      tutorMode?: TutorMode;
      learningDepth?: LearningDepth;
      depthConfirmed?: boolean;
    };

    const agentId: AgentId =
      body.agentId && VALID_AGENTS.has(body.agentId) ? body.agentId : 'antigravity';
    const tutorMode: TutorMode =
      body.tutorMode && VALID_MODES.has(body.tutorMode) ? body.tutorMode : 'socratic';
    const learningDepth =
      body.learningDepth && VALID_DEPTH_SET.has(body.learningDepth)
        ? body.learningDepth
        : undefined;

    const session = store.createSession({
      title: body.title,
      topic: body.topic,
      agentId,
      modelId: body.modelId ?? null,
      reasoningEffort: body.reasoningEffort ?? null,
      thinkingEnabled: body.thinkingEnabled,
      tutorMode,
      learningDepth,
      depthConfirmed: body.depthConfirmed,
    });
    return c.json({ session }, 201);
  });

  api.get('/sessions/:id', (c) => {
    const id = c.req.param('id');
    const session = store.getSession(id);
    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }
    const messages = store.listMessages(id);
    const pendingApprovals = orchestrator.getPendingApprovals(id);
    const activeTurn = orchestrator.getActiveTurn(id);
    return c.json({
      session,
      messages,
      running: orchestrator.isRunning(id),
      activeTurn,
      pendingApprovals,
    });
  });

  api.patch('/sessions/:id', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      title?: string;
      topic?: string;
      agentId?: AgentId;
      modelId?: string | null;
      reasoningEffort?: string | null;
      thinkingEnabled?: boolean;
      tutorMode?: TutorMode;
      learningDepth?: LearningDepth;
      depthConfirmed?: boolean;
    };

    if (body.agentId && !VALID_AGENTS.has(body.agentId)) {
      return c.json({ error: 'Invalid agentId' }, 400);
    }
    if (body.tutorMode && !VALID_MODES.has(body.tutorMode)) {
      return c.json({ error: 'Invalid tutorMode' }, 400);
    }
    if (body.learningDepth !== undefined && !VALID_DEPTH_SET.has(body.learningDepth)) {
      return c.json({ error: 'Invalid learningDepth' }, 400);
    }

    const updated = store.updateSession(id, {
      title: body.title,
      topic: body.topic,
      agentId: body.agentId,
      modelId: body.modelId,
      reasoningEffort: body.reasoningEffort,
      thinkingEnabled: body.thinkingEnabled,
      tutorMode: body.tutorMode,
      learningDepth: body.learningDepth,
      depthConfirmed: body.depthConfirmed,
    });
    if (!updated) {
      return c.json({ error: 'Session not found' }, 404);
    }
    return c.json({ session: updated });
  });

  api.delete('/sessions/:id', async (c) => {
    const id = c.req.param('id');
    await orchestrator.cancelSessionTurn(id).catch(() => {});
    const deleted = store.deleteSession(id);
    if (!deleted) {
      return c.json({ error: 'Session not found' }, 404);
    }
    return c.json({ ok: true });
  });

  api.get('/sessions/:id/events', (c) => {
    const id = c.req.param('id');
    const session = store.getSession(id);
    if (!session) {
      return c.json({ error: 'Session not found' }, 404);
    }

    c.header('Cache-Control', 'no-cache, no-transform');
    c.header('X-Accel-Buffering', 'no');

    return streamSSE(c, async (stream) => {
      let alive = true;

      const sendEvent = (event: StreamEvent) => {
        if (!alive) return;
        void stream.writeSSE({
          event: event.type,
          data: JSON.stringify(event),
        });
      };

      sendEvent({
        type: 'connected',
        sessionId: session.id,
        agentId: session.agentId,
        status: orchestrator.isRunning(session.id) ? 'busy' : 'available',
      });

      const unsubscribe = orchestrator.subscribe(session.id, sendEvent);

      stream.onAbort(() => {
        alive = false;
        unsubscribe();
      });

      while (alive) {
        await stream.sleep(20000);
        if (!alive) break;
        await stream.writeSSE({ event: 'ping', data: '{}' });
      }
    });
  });

  api.post('/sessions/:id/messages', async (c) => {
    const id = c.req.param('id');
    const body = (await c.req.json().catch(() => ({}))) as {
      content?: string;
      terminalContext?: string | null;
      labEnv?: LabEnvironmentState | null;
      locale?: Locale;
      isConceptEntry?: boolean;
    };

    const content = body.content?.trim();
    if (!content) {
      return c.json({ error: 'Message content is required' }, 400);
    }

    try {
      const result = await orchestrator.sendUserMessage({
        sessionId: id,
        content,
        terminalContext: body.terminalContext ?? null,
        labEnv: body.labEnv ?? null,
        locale: body.locale === 'en' ? 'en' : 'zh',
        isConceptEntry: Boolean(body.isConceptEntry),
      });
      const session = store.getSession(id);
      return c.json({ ...result, session }, 202);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const code = msg.includes('not found') ? 404 : msg.includes('already running') ? 409 : 400;
      return c.json({ error: msg }, code);
    }
  });

  api.post('/sessions/:id/cancel', async (c) => {
    const id = c.req.param('id');
    await orchestrator.cancelSessionTurn(id);
    return c.json({ ok: true });
  });

  api.post('/sessions/:id/approvals/:approvalId', async (c) => {
    const approvalId = c.req.param('approvalId');
    const body = (await c.req.json().catch(() => ({}))) as { optionId?: string };
    if (!body.optionId) {
      return c.json({ error: 'optionId is required' }, 400);
    }
    const ok = orchestrator.resolveApproval(approvalId, body.optionId);
    if (!ok) {
      return c.json({ error: 'Approval request not found or already resolved' }, 404);
    }
    return c.json({ ok: true });
  });

  // Unkernel Practice Lab local distro cache (optional Alpine image)
  api.get('/lab/distros', (c) => {
    const alpine = labDistros.getCached('alpine');
    return c.json({
      distros: [
        {
          id: 'base',
          name: 'Base Linux (BusyBox)',
          ready: true,
          sizeBytes: 0,
          description: 'Built into unkernel.wasm — instant offline boot.',
        },
        {
          id: 'alpine',
          name: 'Alpine Linux (aarch64)',
          ready: Boolean(alpine),
          sizeBytes: alpine?.size ?? null,
          url: '/api/lab/distros/alpine',
          description: 'Full Alpine Linux (~4 MB cached locally on first boot).',
        },
      ],
    });
  });

  api.post('/lab/distros/:name/prepare', async (c) => {
    const name = c.req.param('name') as SupportedDistro;
    if (name !== 'alpine') {
      return c.json({ error: 'Only "alpine" distro preparation is enabled.' }, 400);
    }
    try {
      const entry = await labDistros.ensureDistro(name);
      return c.json({ ok: true, name: entry.name, sizeBytes: entry.size, url: `/api/lab/distros/${name}` });
    } catch (err) {
      return c.json(
        {
          error: err instanceof Error ? err.message : String(err),
        },
        502,
      );
    }
  });

  api.on(['GET', 'HEAD'], '/lab/distros/:name', async (c) => {
    const name = c.req.param('name') as SupportedDistro;
    if (name !== 'alpine') {
      return c.json({ error: 'Unsupported distro' }, 404);
    }
    try {
      return await labDistros.serveRange(c, name);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
  });

  // Isolated subprocess repair for failed Unkernel auto-setup (does not touch main session)
  api.post('/lab/repair', async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      agentId?: AgentId;
      modelId?: string | null;
      locale?: Locale;
      failed?: LabSetupResult;
      labEnv?: LabEnvironmentState | null;
    };

    if (!body.failed || !body.failed.plan) {
      return c.json({ error: 'failed setup diagnostics are required' }, 400);
    }

    const agentId: AgentId =
      body.agentId && VALID_AGENTS.has(body.agentId) ? body.agentId : 'antigravity';
    const locale: Locale = body.locale === 'en' ? 'en' : 'zh';

    try {
      const repair = await orchestrator.repairLabSetup({
        agentId,
        modelId: body.modelId ?? null,
        locale,
        failed: body.failed,
        labEnv: body.labEnv ?? null,
      });
      return c.json({ repair });
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
  });

  // Caching reverse-proxy for Alpine APK packages (allowlisted to /alpine/*)
  api.on(['GET', 'HEAD'], '/lab/apk/*', async (c) => {
    const fullPath = c.req.path;
    const prefix = '/api/lab/apk/';
    const idx = fullPath.indexOf(prefix);
    const subpath = idx >= 0 ? fullPath.slice(idx + prefix.length) : '';
    try {
      return await labDistros.proxyAlpineApk(c, subpath);
    } catch (err) {
      return c.json(
        { error: err instanceof Error ? err.message : String(err) },
        502,
      );
    }
  });

  app.route('/api', api);

  // Production static SPA serving (dist/web)
  if (staticDir && existsSync(staticDir)) {
    const rootResolved = resolve(staticDir);
    const indexPath = join(rootResolved, 'index.html');

    app.get('*', (c) => {
      if (c.req.path.startsWith('/api/')) {
        return c.json({ error: 'Not Found' }, 404);
      }

      const relPath = c.req.path === '/' ? 'index.html' : c.req.path.replace(/^\/+/, '');
      const candidate = resolve(rootResolved, relPath);
      const isInsideRoot =
        candidate === rootResolved || candidate.startsWith(`${rootResolved}/`);

      const filePath =
        isInsideRoot && existsSync(candidate) && statSync(candidate).isFile()
          ? candidate
          : indexPath;

      if (!existsSync(filePath)) {
        return c.text('Web UI not built. Run `npm run build` first.', 404);
      }

      const ext = extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
      const data = readFileSync(filePath);
      return c.body(data, 200, {
        'Content-Type': mime,
        'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      });
    });
  }

  return app;
}
