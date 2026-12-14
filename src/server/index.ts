import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { AuthManager, loadOrCreateAccessToken } from './auth.js';
import { LearningStore } from './db.js';
import { AgentOrchestrator } from './agents/registry.js';
import { LabDistroManager } from './lab.js';
import { createApp } from './app.js';

// Load local `.env` if present (does not override already-set environment variables)
const dotenvPath = resolve(process.cwd(), '.env');
if (existsSync(dotenvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(dotenvPath);
}

const HOST = process.env.HOST?.trim() || '127.0.0.1';
const PORT = Number(process.env.PORT || 3737);
const WORKSPACE_CWD = resolve(process.env.SOCRATIC_WORKSPACE_DIR || process.cwd());
const DATA_DIR = resolve(process.env.SOCRATIC_DATA_DIR || join(WORKSPACE_CWD, 'data'));
const DB_PATH = process.env.SOCRATIC_DB_PATH || join(DATA_DIR, 'socratic-lab.db');
const TOKEN_PATH = join(DATA_DIR, '.access-token');
const STATIC_DIR = resolve(process.cwd(), 'dist', 'web');

const store = new LearningStore(DB_PATH);
const authConfig = loadOrCreateAccessToken(TOKEN_PATH);
const auth = new AuthManager(authConfig);
const orchestrator = new AgentOrchestrator(store, WORKSPACE_CWD);
const labDistros = new LabDistroManager(DATA_DIR);

const app = createApp({
  store,
  auth,
  orchestrator,
  labDistros,
  staticDir: STATIC_DIR,
});

const server = serve(
  {
    fetch: app.fetch,
    hostname: HOST,
    port: PORT,
  },
  (info) => {
    const isNonLoopback = HOST !== '127.0.0.1' && HOST !== 'localhost' && HOST !== '::1';
    console.log('');
    console.log('┌───────────────────────────────────────────────────────────┐');
    console.log('│  Socratic Lab — Local-First AI Learning Workbench         │');
    console.log('└───────────────────────────────────────────────────────────┘');
    console.log(`  Server:      http://${info.address}:${info.port}`);
    console.log(`  Database:    ${DB_PATH}`);
    console.log(`  Workspace:   ${WORKSPACE_CWD}`);
    console.log(
      `  Auth mode:   ${
        authConfig.requireAuthLocal
          ? 'Token required for ALL connections (including localhost)'
          : 'Loopback auto-allowed; Token REQUIRED for remote/tunnel access'
      }`,
    );
    if (authConfig.tokenSource === 'generated') {
      console.log(`  AccessToken: ${authConfig.token}`);
      console.log(`  Saved to:    ${authConfig.tokenFilePath} (chmod 600)`);
    } else if (authConfig.tokenSource === 'file') {
      console.log(`  AccessToken: loaded from ${authConfig.tokenFilePath}`);
    } else {
      console.log('  AccessToken: loaded from SOCRATIC_ACCESS_TOKEN env var');
    }
    if (isNonLoopback) {
      console.log('  [SECURITY] Bound to non-loopback interface; ensure HTTPS reverse proxy is in front.');
    }
    console.log('');
  },
);

async function shutdown(signal: string): Promise<void> {
  console.log(`\nReceived ${signal}, shutting down Socratic Lab...`);
  server.close();
  await orchestrator.dispose();
  store.close();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
