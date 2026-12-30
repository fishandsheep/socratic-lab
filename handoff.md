# Handoff — Socratic Lab

## 2026-12-30 · 工作台界面

保留深浅色主题，更新欢迎插图、主题与历史图标、输入区控件及动效。改动包含新增 src/web/components/StudyBook.tsx。公网入口沿用上轮优化，前端更新后执行 npm run build:web。

- 已验证 npm run typecheck、npm test（56 项）、npm run build、Chromium 双主题桌面与移动布局、减弱动态效果、公网登录页。
- 最终失败项与阻塞项均无。移动预检曾有一次 dimensions 报错，后续未复现。终端异步块仍有体积提示。
- 未执行公网明文登录、真实 AI 发消息、实体手机测试。本轮未提交或推送。

## 历史记录

> Updated: 2026-12-18 (after Iteration 2 — Personalized Socratic Learning Loop + `orch-review` quality gate passed)

## Current State
Socratic Lab has completed Iteration 1 & Iteration 2 through the `/orch` pipeline (`brief → ship → review`), passed all 28 automated tests and real Chromium desktop/mobile end-to-end checks, and is ready for personal daily use:
- **Personalized Socratic Learning Loop (Iteration 2)**:
  - **Learner Profile & AI Tutor Persona**: SQLite-persisted `settings` (`GET/PUT /api/profile`) combining learner role (`elementary` / `middle_high` / `university` / `career_switch` / `engineer` / `custom` + background note), AI tutor style (`plain` / `concise` / `vivid` / `rigorous` / `custom` + style note), and global default depth. Editable anytime via the `ProfileModal` and injected live into every turn (`[Learning Context]`).
  - **Atomic Single-Concept Starter Topics + AI Refresh**: Curated 8 focused single-concept starter cards (splitting broad topics like HTTPS/TLS/Crypto into atomic 10–15 min concepts) plus welcome-screen optional domain filter and `AI Refresh` (`POST /api/topics/refresh`) powered by an isolated ephemeral agent subprocess with history deduplication and `localStorage` caching.
  - **Concept Intro → Interactive Depth Picker → Turn-Paced Socratic Loop**: On Turn 1 in Socratic mode (only when clearly learning a concept; debugging/concrete questions skip directly to Q&A), AI gives a concise 3-bullet icebreaker + ```` ```depth-picker ```` interactive card (`shallow` 3–4 turns / `medium` 5–7 turns / `deep` 8–12 turns). Backend tracks Q&A turns and enforces pacing; users can also switch depth mid-session from the active-session header.
  - **Post-Mastery Related Concepts (`next-concepts`)**: At target wrap-up or on demand, AI emits interactive ```` ```next-concepts ```` cards that one-click launch a focused follow-up learning session.
- **Socratic AI Tutor**: Jane Street `socratic-tutor` pedagogy with one-click Chinese / English (`中 / EN`) UI, prompt, and export switching, structured 0–5 Skill Map auto-parsing (deduplicated latest map) & persistent progress drawer, interactive ```` ```visual ```` diagram engine, Direct Q&A escape hatch, collapsible reasoning traces, tool call timelines, and interactive permission approval cards.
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
