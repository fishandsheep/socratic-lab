# State — Socratic Lab — 2026-12-14

## State
可运行的个人 MVP 已成型且构建/单测全绿，已实现中英文切换、Antigravity/OpenCode 实机流式对话、浏览器内 Alpine Unkernel + 本地 APK 缓存代理 + `git` 自动预装，但尚无 Git 仓库基线，且在首轮前模型选择、SSE 断线恢复、结构化技能进度、前端包体优化与 `.env` 加载等方面存在明显生产化短板。

## Baseline
- **Build & Typecheck**：`tsc --noEmit`、`tsc -p tsconfig.server.json`、`vite build` 全部通过（exit 0）。
  - 注意：`dist/web/assets/index-*.js` 达 **1.98 MB**（gzip 621 kB），主因 `rehype-highlight` 全量引入了 `highlight.js` 所有语言包且未做代码分割，移动端远程访问首屏偏重。
- **Tests**：`node --test --import tsx src/server/__tests__/server.test.ts` **4/4 通过**（SQLite 持久化、远程鉴权 + COOP/COEP + APK 路径穿越拦截、事件流与交互审批、Codex 协议握手/审批）。
- **Codebase & Git**：
  - `src/` 共 26 个文件 / ~6,890 行（TypeScript + React + Hono）；存在运行时目录 `data/`（用户已在 21:26 本地运行过）。
  - **尚未初始化 Git 仓库**，无 `handoff.md`（建议在进入 `orch-ship` 前先建立基线提交，以便 `orch-review` 精确做 diff 审查）。

## Environment
- **可用能力**：Node `v26.15.0`（内置 `node:sqlite` 与 `process.loadEnvFile`）、`npm`、`git`、`Chromium 159.0.8154.58`（支持 WebAssembly JSPI）、`agy v1.5.30`、`opencode v2.5.1`、`docker`。
- **缺失 / 限制**：
  - `codex` 未安装（无法实机验证 Codex CLI，只能验证协议层）。
  - `tailscale`、`cloudflared` 未安装（无法在本机实测公网 HTTPS 隧道，可用代理头与本地 HTTPS/reverse-proxy 验证鉴权逻辑）。
  - `pnpm` shim 未配置默认版本，统一使用 `npm`。

## Claims vs Verified

| 声明能力 | 实测状态 | 证据 / 发现的缺口 |
| --- | --- | --- |
| 构建、单测、SQLite 持久化、远程 401/Cookie 鉴权 | **已验证** | 基线全绿（4/4 pass）；但 `.env` 未自动加载（`.env.example` 与运行行为不一致） |
| Antigravity (`agy acp`) & OpenCode (`opencode acp`) 流式对话 | **已实机验证** | 前期实测通过；**缺口**：首次发消息前 `GET /api/agents` 返回空 `models: []`，无法提前选模型；刷新或手机切后台后无法恢复进行中（in-flight）的流式半截输出 |
| Codex CLI (`codex app-server`) | **仅协议验证** | 本机无 `codex` 二进制，仅通过模拟 JSON-RPC 进程测试 |
| Unkernel Alpine + 本地 APK 缓存 + `git` + 中英文切换 | **已在 Chromium 159 验证** | 冷启自动装好 `git 2.54.1` 且控制台 0 报错；本次 takeover 另实测验证了 `echo "hello_pipe" \| tutor why 6 bytes` 宿主命令通道畅通（`exit 0`） |
| 学习体验与日常打磨 | **存在缺口** | 1) 技能图谱仅纯 ASCII 文本无独立进度面板；2) 会话删除无二次确认且不支持重命名/导出笔记；3) 桌面端左右栏不可拖拽调宽；4) `TerminalLab.tsx` 偏长（单文件耦合启动/UI/工具安装）；5) 缺少错误恢复与移动端快捷键/触控优化 |

## Suggested Next Move
进入 **`orch-outclass`**（竞品对标），挑选 3–4 个标杆学习/沙箱产品，明确哪些体验必须对齐、哪些要超越、哪些保持 Socratic Lab 独有优势，再据此排定 `orch-ship` 任务清单（并顺手初始化 Git 基线提交以便收口审查）。

## 2026-12-30 · 界面基线
- 状态：feat/knowns-ui-redesign，已有两次本地 UI 提交，未推送。保留前轮公网优化、AGENTS.md 和 .oil-ui/。gh 未列出开放 PR 或 issue。
- 环境：Node 26.15.1、Chromium、Docker CLI 可用。无须容器或提权。
- 验证：build、typecheck、55 项测试通过，超过旧交接的 28 项。浏览器核对新建学习页。旧版全链路结论不外推到本轮。
- 本次按 orch 默认连续推进，失败先定位复验。下一步对照控件层次与交互。
