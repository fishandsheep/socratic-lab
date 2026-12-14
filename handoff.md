# Handoff — Socratic Lab

> Updated: 2026-12-14 (after `orch-review` quality gate passed)

## Current State
Socratic Lab has completed the full `/orch` pipeline (`brief → takeover → outclass → ship → review`), passed all 7 automated tests and real Chromium 159 end-to-end checks, and is ready for personal daily use:
- **Socratic AI Tutor**: Jane Street `socratic-tutor` pedagogy with one-click Chinese / English (`中 / EN`) UI, prompt, and export switching, structured 0–5 Skill Map auto-parsing (deduplicated latest map) & persistent progress drawer, Direct Q&A escape hatch, collapsible reasoning traces, tool call timelines, and interactive permission approval cards.
- **Unified Local Agents**:
  - `Antigravity CLI (agy acp)`: live-verified streaming + coalesced pre-turn model discovery (20 models, accurate default selection).
  - `OpenCode (opencode acp)`: live-verified streaming + coalesced pre-turn model discovery (27 models).
  - `Codex CLI (codex app-server)`: protocol-verified via stdio JSON-RPC harness (not live-verified; `codex` binary not installed on host).
- **In-Browser Practice Lab (Unkernel Linux 7.x Wasm)**:
  - Boots Alpine Linux v3.24 (aarch64) by default with IndexedDB persistent disk, local caching APK mirror (`/api/lab/apk/*`), auto-installed Git toolkit (`git`, `bash`, `tree`), one-click Python 3 / C-Systems / Net-CLI toolkits, and a quick **Fresh Lab (`~/sandbox`)** scenario reset button that preserves installed packages.
  - Deep two-way Tutor ↔ Lab loop: live `[Practice Lab Environment]` context injection, auto-attached terminal output, one-click `Run in Lab` → `Send result to Tutor`, and in-Linux `/run/kw/bin/tutor` host command.
- **Local-First Storage & Security**:
  - Node built-in `node:sqlite` (WAL mode, smooth `skill_map_json` schema migration).
  - Built-in `.env` loading (`process.loadEnvFile`), `127.0.0.1:3737` default bind, timing-safe token + `HttpOnly` cookie auth gate for all remote/proxied requests, COOP/COEP headers.
- **Ergonomics & Bundle**:
  - Viewport-safe desktop draggable split-pane resize (persisted in `localStorage`), touch/keyboard accessible inline session rename & safe inline delete confirmation, bilingual safe Markdown note export (`.md`), race-free SSE in-flight turn recovery (`getSession` → SSE `turn_snapshot`), and code-split frontend (`index.js` 77.4 kB / 24.2 kB gzip).

## Key Commands
```bash
npm run typecheck   # tsc --noEmit
npm test            # 7 backend, security, protocol & review-pinning tests
npm run build       # Vite SPA + Hono server
npm start           # Serve http://127.0.0.1:3737
```

## Orchestrator Artifacts
- [orch/00-brief.md](./orch/00-brief.md)
- [orch/01-state.md](./orch/01-state.md)
- [orch/02-competition.md](./orch/02-competition.md)
- [orch/03-tasks.md](./orch/03-tasks.md)
- [orch/04-review.md](./orch/04-review.md)
