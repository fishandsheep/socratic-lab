# Socratic Lab

A **local-first AI learning workbench** that turns local coding agents into a **Socratic Tutor** (inspired by Jane Street's `socratic-tutor` pedagogy) paired side-by-side with a real **in-browser Linux terminal** powered by **Unkernel** (Linux 7.x compiled to WebAssembly).

## Architecture Overview

```text
Browser (React + Vite + xterm.js + Unkernel Wasm Linux)
  │
  ├── HTTPS / Localhost (COOP + COEP headers, Auth Gate for remote/tunnel access)
  │
  └── Hono Server (127.0.0.1:3737)
        ├── Auth Layer (timing-safe token -> HttpOnly cookie, loopback vs remote check, rate limit)
        ├── LearningStore (Node built-in `node:sqlite`, WAL mode -> ./data/socratic-lab.db)
        ├── LabDistroManager (optional HTTP Range cache for Alpine Linux .erofs)
        └── AgentOrchestrator + SSE Event Stream (/api/sessions/:id/events)
              ├── AntigravityAdapter   -> `agy acp` (ACP v1 JSON-RPC over stdio)
              ├── OpenCodeAdapter      -> `opencode acp` (ACP v1 JSON-RPC over stdio)
              └── CodexAppServerAdapter -> `codex app-server` (Bidirectional JSON-RPC over stdio)
```

### Key Technical Choices & Rationale

- **Node built-in `node:sqlite` (`DatabaseSync`)**: Zero native addon compilation on Node 22+/26+, full ACID + WAL local persistence in `./data/socratic-lab.db`.
- **Unified Agent Adapter Layer (`src/server/agents/`)**: Frontend and Socratic teaching logic depend only on normalized `StreamEvent` objects (`thinking_delta`, `text_delta`, `tool_call`, `approval_required`, `usage`, `turn_done`).
  - **Antigravity** and **OpenCode** both share `AcpAgentAdapter` (ACP v1 JSON-RPC over stdio). Probing OpenCode v2.5.1 showed its background HTTP server requires explicit auth, whereas `opencode acp` works out-of-the-box with the user's existing local OpenCode auth and configured providers/models.
  - **Codex CLI** uses a dedicated `CodexAppServerAdapter` implementing `codex app-server` (`initialize` → `initialized` → `thread/start` → `turn/start` → `item/*` + `item/*/requestApproval`).
- **In-browser Unkernel Practice Lab**: Boots a real Linux 7.x kernel directly in the browser tab via WebAssembly JSPI.
  - Defaults to **Alpine Linux (~4 MB, cached once on local host)** with an **IndexedDB persistent disk** so installed packages and practice repos survive page refreshes (automatically falls back to offline Base Linux if the host has no internet on first boot).
  - Local caching Alpine APK mirror proxy (`/api/lab/apk/*`, strictly allowlisted to `dl-cdn.alpinelinux.org/alpine/*`) wired through Unkernel's `fetchRoutes`, so `sudo apk add ...` works locally and over mobile HTTPS tunnels without external Wisp proxies.
  - **AI-Driven Auto-Provisioning (`lab-setup`) & Per-Session Isolation**: Each session runs in its own isolated `~/labs/<session>` directory while sharing installed Alpine packages across sessions; the Tutor emits minimal `lab-setup` plans on demand, with isolated background repair diagnostics if setup fails.
- **Personalized Socratic Learning Loop**:
  - **Learner Profile, AI Tutor Persona & Default Depth (`GET/PUT /api/profile`)**: Persisted in SQLite `settings` and editable anytime from the **Profile** modal (`ProfileModal`). Combines learner background presets (`elementary`, `middle_high`, `university`, `career_switch`, `engineer`, `custom` + background note), AI tutor style presets (`plain`, `concise`, `vivid`, `rigorous`, `custom` + style note), and a global default depth—injected on every turn via a compact `[Learning Context]` header so mid-session changes take effect immediately.
  - **Atomic Single-Concept Topics & AI Refresh (`POST /api/topics/refresh`)**: Starter cards focus on single 10–15 minute atomic concepts (e.g., splitting TLS certificate chains and asymmetric signatures into dedicated sessions). The welcome screen supports optional domain filtering and **AI Refresh**, powered by an isolated ephemeral agent subprocess with recent-session deduplication and `localStorage` caching.
  - **Concept Intro → Depth Picker (` ```depth-picker `) → Turn Pacing**: In Socratic mode, when the learner starts a new concept, Turn 1 delivers a concise 3-bullet icebreaker (what it is, why it emerged, what problem it solves) plus an interactive depth selector (**Quick Overview** 3–4 turns / **Solid Grasp** 5–7 turns / **Deep Mastery** 8–12 turns), while concrete debugging/troubleshooting questions skip straight to Socratic guidance. Backend turn tracking paces wrap-up, and active sessions include a header depth switcher.
  - **Post-Mastery Related Concepts (` ```next-concepts `)**: At wrap-up or via the **Next Concepts** quick action, the Tutor emits clickable follow-up concept cards that one-click launch a fresh focused session. Both `depth-picker` and `next-concepts` are stabilized during streaming to prevent raw JSON flicker, and Markdown note exports strip picker JSON while formatting recommended concepts cleanly.
- **Interactive Visual Concept Engine (` ```visual ` DSL)**:
  - **Compact Declarative Diagrams**: Supports `graph` (auto-laid-out `lr`/`tb`/`grid`/`ring` + swimlane groups, draggable nodes, step-by-step animated packets and cumulative node patches), `sequence` (playable protocol timelines with live actor state badges), and `chart` (live formula-driven line/bar charts powered by the safe expression evaluator in `src/shared/visualExpr.ts` with interactive sliders, toggles, and selectors).
  - **Resilient Parsing & Streaming**: `normalizeMarkdownFences` splits inline-glued code fences without disturbing prose mentions; `stabilizeStreamingMarkdown` renders a compact `visual-loading` skeleton during streaming; `parseVisualSpec` tolerates LLM JSON glitches including comments, trailing commas, field aliases, and unbalanced closing delimiters (`repairJsonDelimiters`).
  - **Visual ↔ Tutor Loop**: Click any node, edge, or step to inspect details and click **Ask Tutor about this** to probe deeper, or trigger a diagram directly from the composer.
- **Precision Developer UI & Dual Theme (`Graphite Ink` / `Crisp Paper`)**:
  - **Surfaces over Borders**: Borderless editorial Markdown stream for tutor replies, micro-luminance surface hierarchy, AA-verified contrast (`≥ 12px` metadata, `15px / 1.68` prose, `tabular-nums` telemetry), and synchronized dark/light xterm.js terminal palettes accented with **Warm Socratic Amber** (`#f59e0b` dark / `#b45309` light).
  - **Tactile & Non-Blocking Feedback**: Gliding segmented switches (`SegmentedControl`), tactile press states, directional popovers/modals, non-blocking action toasts (`ToastHost`) for copy/export/terminal-sync, and full `prefers-reduced-motion` support.
- **Deep Two-Way Tutor ↔ Terminal Loop**:
  - **Chinese / English UI & Pedagogy Toggle (`中 / EN`)**: Full interface, starter topics, quick actions, and Socratic Tutor default language switch in one click.
  - **Environment-Aware Tutor**: Every turn shares `[Practice Lab Environment]` (distro, installed tools, workspace path, disk free space, `apk` status) and can auto-attach recent terminal output.
  - **Run in Lab → Send Result Loop**: Every shell code block has a **Run in Lab** button, followed by a one-click banner to send the resulting terminal output back to the Tutor.
  - **In-Linux `tutor` Command**: Registered via Unkernel host commands (`/run/kw/bin/tutor`), allowing learners to run `tutor <question>` or `git log --oneline | tutor <question>` straight from Linux.

## Verification Status

| Capability | Status on This Host | Notes |
| --- | --- | --- |
| Hono API + Static SPA + COOP/COEP | **Verified** | Built and served on `127.0.0.1` with `crossOriginIsolated === true` |
| SQLite Learning History | **Verified** | Session + message persistence & reload verified by unit tests and live E2E |
| Antigravity (`agy acp` v1.5.30) | **Verified Live** | Real streaming SSE Socratic turn + model listing |
| OpenCode (`opencode acp` v2.5.1) | **Verified Live** | Real streaming SSE Socratic turn + reasoning trace + model options |
| Codex CLI (`codex app-server`) | **Protocol-tested only (Not live-verified)** | `codex` binary is not installed on this machine; adapter verified against a stdio JSON-RPC protocol harness in `npm test` |
| Unkernel Browser Linux + xterm.js | **Verified in Chromium 159** | Booted Linux 7.3.8+ aarch64 in headless Chromium (`Unkernel Live`, zero console errors) and executed Linux commands (`uname -a`, `echo hello \| wc -c`) |
| Tool Approval Flow | **Verified via tests** | Interactive approval card + `/api/sessions/:id/approvals/:approvalId` verified in backend & Codex protocol tests |
| Remote Access Auth Gate | **Verified** | Proxied/remote requests blocked with `401`, unlocked via timing-safe token → `HttpOnly` cookie |
| Personalized Learning Loop, Visual Engine & Dual-Theme UI | **Verified** | 28 automated tests (`server.test.ts`, `streaming.test.ts`, `visual.test.ts`) + live API & headless Chromium desktop (`1280×800`) and mobile (`390×844`) E2E checks |

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Development mode (Hono watch + Vite HMR)

```bash
npm run dev
```

- Web UI: `http://127.0.0.1:5173`
- Hono API: `http://127.0.0.1:3737`

### 3. Production mode (Recommended for daily use & remote tunnels)

```bash
npm run build
npm start
```

Open `http://127.0.0.1:3737` in a WebAssembly JSPI-capable browser (**Chrome/Edge 137+**, **Firefox 153+**, or **Safari 27+**).

## Configuration

See [`.env.example`](./.env.example). All configuration is optional:

- `HOST` (default `127.0.0.1`) and `PORT` (default `3737`)
- `SOCRATIC_DATA_DIR` (default `./data`)
- `SOCRATIC_ACCESS_TOKEN` (optional; if unset, a random token is auto-generated and saved to `data/.access-token` with `0600` permissions)
- `SOCRATIC_REQUIRE_AUTH_LOCAL=true` to require token login even from localhost
- `AGY_BIN`, `OPENCODE_BIN`, `CODEX_BIN` to override agent CLI paths

## Secure Remote Access (Phone / Other Devices)

Socratic Lab binds to `127.0.0.1:3737` by default and **never** allows unauthenticated remote access. Whenever proxy forwarding headers (`X-Forwarded-For`, `CF-Connecting-IP`, `Forwarded`, etc.) or non-loopback connections are detected, the server requires your local access token (printed on first startup or stored in `data/.access-token`).

### Option A: Tailscale Serve (Recommended — Zero-config private HTTPS)

```bash
# Start Socratic Lab locally
npm run build && npm start

# Expose privately to your tailnet with automatic HTTPS
tailscale serve --bg 3737
```

Open the `https://<your-machine>.<tailnet>.ts.net` URL on your phone browser and sign in with the token from `data/.access-token`.

### Option B: Cloudflare Tunnel (`cloudflared`)

```bash
npm run build && npm start
cloudflared tunnel --url http://127.0.0.1:3737
```

Open the generated `https://*.trycloudflare.com` (or your named tunnel domain) on your phone and unlock with your local access token.

> **Security note**: Never expose `HOST=0.0.0.0` directly to the public internet without HTTPS. Unkernel also requires a secure context (`https://` or `localhost`) and `COOP`/`COEP` headers (already set by Hono) to run cleanly.

## Verification Steps

```bash
# 1. Typecheck both frontend & backend
npm run typecheck

# 2. Run automated backend, streaming, visual DSL, auth, SQLite & Codex protocol tests
npm test

# 3. Build web SPA + server
npm run build
```
