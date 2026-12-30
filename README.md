# Socratic Lab

Socratic Lab is a local-first learning workbench. Ask a question, explore a diagram, and test your ideas in a browser-based Linux terminal. Your local agent CLI runs the conversation. The tutor determines how the lesson is taught.

Optional local read-aloud for tutor replies is available through [NeuTTS setup (中文)](docs/neutts.md).

## Choose a learning method

Use the graduation cap in the message toolbar to choose a tutor. Try the same question with both methods, such as **Why do two processes see different data at the same address?**

| Method | What happens |
| --- | --- |
| **Auto** | Uses a topic recommendation when available. Otherwise, local rules consider the first question and learner profile before the agent starts answering. |
| **Socrates** | Asks you to predict what would happen without address isolation, then tests your reasoning with a counterexample. |
| **Feynman** | Explains address mapping with a familiar analogy, points out its limits, then asks you to teach the idea back. |

Tutor selection belongs to each session. Switching tutors keeps your transcript, learning depth, Skill Map, and lab workspace. The new agent context receives the latest 12 messages and available progress. Older sessions open with Socrates.

## Work with a conversation

- **Copy** the text of your own question or a tutor reply.
- **Edit** a previous question in place. Select **Resend** or press Ctrl/⌘ + Enter to replace it and generate a new answer. Escape cancels the edit.
- **Resending permanently removes all later messages.** The server rebuilds the agent context and restores the last Skill Map in the retained history. The original terminal attachment stays with the question. Commands already executed in Linux are not undone.
- **Export** the session as Markdown to keep a copy before changing the conversation. Replies retain their original tutor attribution.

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

### How it works

- **Node built-in `node:sqlite` (`DatabaseSync`)**: Zero native addon compilation on Node 22+/26+, full ACID + WAL local persistence in `./data/socratic-lab.db`.
- **Unified Agent Adapter Layer (`src/server/agents/`)**: Frontend and teaching logic depend only on normalized `StreamEvent` objects (`thinking_delta`, `text_delta`, `tool_call`, `approval_required`, `usage`, `turn_done`).
  - **Antigravity** and **OpenCode** both share `AcpAgentAdapter` (ACP v1 JSON-RPC over stdio). Probing OpenCode v2.5.1 showed its background HTTP server requires explicit auth, whereas `opencode acp` works out-of-the-box with the user's existing local OpenCode auth and configured providers/models.
  - **Codex CLI** uses a dedicated `CodexAppServerAdapter` implementing `codex app-server` (`initialize` → `initialized` → `thread/start` → `turn/start` → `item/*` + `item/*/requestApproval`).
- **In-browser Unkernel Practice Lab**: Boots a real Linux 7.x kernel directly in the browser tab via WebAssembly JSPI.
  - Defaults to **Alpine Linux (~4 MB, cached once on local host)** with an **IndexedDB persistent disk** so installed packages and practice repos survive page refreshes (automatically falls back to offline Base Linux if the host has no internet on first boot).
  - Local caching Alpine APK mirror proxy (`/api/lab/apk/*`, strictly allowlisted to `dl-cdn.alpinelinux.org/alpine/*`) wired through Unkernel's `fetchRoutes`, so `sudo apk add ...` works locally and over mobile HTTPS tunnels without external Wisp proxies.
  - **AI-Driven Auto-Provisioning (`lab-setup`) & Per-Session Isolation**: Each session runs in its own isolated `~/labs/<session>` directory while sharing installed Alpine packages across sessions; the Tutor emits minimal `lab-setup` plans on demand, with isolated background repair diagnostics if setup fails.
- **Personalized Learning Loop**:
  - **Learner profile and tutor style (`GET/PUT /api/profile`)**. Choose a self-taught beginner or experienced engineer profile and a concise or vivid tutor style. SQLite stores both choices. Changes apply on the next turn. Adjust learning depth within each session.
  - **Atomic Single-Concept Topics & AI Refresh (`POST /api/topics/refresh`)**: Starter cards focus on single 10–15 minute atomic concepts (e.g., splitting TLS certificate chains and asymmetric signatures into dedicated sessions). The welcome screen supports optional domain filtering and **AI Refresh**, powered by an isolated ephemeral agent subprocess with recent-session deduplication and `localStorage` caching.
  - **Learning depth**: Choose Quick Overview (3–4 turns), Solid Grasp (5–7 turns), or Deep Mastery (8–12 turns) in Learning settings. Changes apply to the next turn and new sessions.
  - **Post-Mastery Related Concepts (` ```next-concepts `)**: At wrap-up or via the **Next Concepts** quick action, the Tutor emits clickable follow-up concept cards that one-click launch a fresh focused session. Both `depth-picker` and `next-concepts` are stabilized during streaming to prevent raw JSON flicker, and Markdown note exports strip picker JSON while formatting recommended concepts cleanly.
- **Interactive Visual Concept Engine (` ```visual ` DSL)**:
  - **Compact Declarative Diagrams**: Supports `graph` (auto-laid-out `lr`/`tb`/`grid`/`ring` + swimlane groups, draggable nodes, step-by-step animated packets and cumulative node patches), `sequence` (playable protocol timelines with live actor state badges), and `chart` (live formula-driven line/bar charts powered by the safe expression evaluator in `src/shared/visualExpr.ts` with interactive sliders, toggles, and selectors).
  - **Resilient Parsing & Streaming**: `normalizeMarkdownFences` splits inline-glued code fences without disturbing prose mentions; `stabilizeStreamingMarkdown` renders a compact `visual-loading` skeleton during streaming; `parseVisualSpec` tolerates LLM JSON glitches including comments, trailing commas, field aliases, and unbalanced closing delimiters (`repairJsonDelimiters`).
  - **Visual ↔ Tutor Loop**: Click any node, edge, or step to inspect details and click **Ask Tutor about this** to probe deeper, or trigger a diagram directly from the composer.
- **Precision Developer UI & Dual Theme (`Graphite Ink` / `Crisp Paper`)**:
  - **Surfaces over Borders**: Borderless editorial Markdown stream for tutor replies, micro-luminance surface hierarchy, AA-verified contrast (`≥ 12px` metadata, `15px / 1.68` prose, `tabular-nums` telemetry), and synchronized dark/light xterm.js terminal palettes accented with **Warm Socratic Amber** (`#f59e0b` dark / `#b45309` light).
  - **Tactile & Non-Blocking Feedback**: Gliding segmented switches (`SegmentedControl`), tactile press states, directional popovers/modals, non-blocking action toasts (`ToastHost`) for copy/export/terminal-sync, and full `prefers-reduced-motion` support.
- **Deep Two-Way Tutor ↔ Terminal Loop**:
  - **Chinese / English UI & Pedagogy Toggle (`中 / EN`)**: Full interface, starter topics, quick actions, and tutor language switch in one click.
  - **Environment-Aware Tutor**: Every turn shares `[Practice Lab Environment]` (distro, installed tools, workspace path, disk free space, `apk` status) and can auto-attach recent terminal output.
  - **Run in Lab → Send Result Loop**: Every shell code block has a **Run in Lab** button, followed by a one-click banner to send the resulting terminal output back to the Tutor.
  - **In-Linux `tutor` Command**: Registered via Unkernel host commands (`/run/kw/bin/tutor`), allowing learners to run `tutor <question>` or `git log --oneline | tutor <question>` straight from Linux.

## Agent behavior and latency

Teaching instructions live in [src/shared/tutors](./src/shared/tutors). Both tutors use the same agent adapters, visual diagrams, terminal tools, and streaming protocol.

OpenCode prefers **Low** for new sessions when the model advertises it and no effort was selected. Existing sessions keep their configured effort. Use the brain menu to adjust it. When thinking is off, the app requests `none` if available, falling back to `low` for supported OpenCode models. Some models still perform internal reasoning before returning text.

The server forwards text as it arrives. If a provider delivers the entire reply in one batch, the browser reveals it progressively. Changing tutors starts a fresh remote context and can add startup time.

## Quick Start

Use Node.js with built-in `node:sqlite` support and install and authenticate at least one agent CLI (`agy`, `opencode`, or `codex`). The Linux lab requires a browser with WebAssembly JSPI support.

### 1. Install dependencies

```bash
npm ci
```

### 2. Development mode (Hono watch + Vite HMR)

```bash
npm run dev
```

- Web UI: `http://127.0.0.1:5173`
- Hono API: `http://127.0.0.1:3737`

Localhost keeps hot reload. When the Host header contains a remote address, Vite proxies the homepage and assets to Hono if `dist/web/index.html` exists. Run `npm run build:web` after frontend changes to refresh that bundle. For public access, use an HTTPS tunnel to the production server on port 3737. The Vite development server exposes development files.

### 3. Production mode (Recommended for daily use & remote tunnels)

```bash
npm run build
npm start
```

Open `http://127.0.0.1:3737`.

## Configuration

See [`.env.example`](./.env.example). All configuration is optional:

- `HOST` (default `127.0.0.1`) and `PORT` (default `3737`)
- `SOCRATIC_DATA_DIR` (default `./data`)
- `SOCRATIC_ACCESS_TOKEN` (optional; if unset, a random token is auto-generated and saved to `data/.access-token` with `0600` permissions)
- `SOCRATIC_REQUIRE_AUTH_LOCAL=true` to require token login even from localhost
- `AGY_BIN`, `OPENCODE_BIN`, `CODEX_BIN` to override agent CLI paths

### Mobile voice input

Allow microphone access on localhost or HTTPS. Use browser speech recognition where supported, or configure SiliconFlow, Groq, or an OpenAI-compatible transcription endpoint in the voice settings or through the variables in [`.env.example`](./.env.example). Cloud transcription sends audio to the configured service. Browser recognition may also use a remote service. Keep API keys and the local `data/` directory private.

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

# 2. Test agent protocols, tutoring, edits, streaming, diagrams, voice input and persistence
npm test

# 3. Build web SPA + server
npm run build
```
