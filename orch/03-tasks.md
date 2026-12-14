# Tasks — Socratic Lab — 2026-12-14

依据 [00-brief.md](./00-brief.md)、[01-state.md](./01-state.md) 与 [02-competition.md](./02-competition.md) 生成。每个任务均已通过实测验证。

| ID | Task | Done looks like | Verification | Status |
| --- | --- | --- | --- | --- |
| T1 | Git 基线初始化 + `.env` 自动加载 | 初始化本地 git 仓库并建立基线 commit `761095e`；`src/server/index.ts` 启动时通过 `process.loadEnvFile` 自动加载 `.env` | `git log -1` (`761095e`) + `tsc` & 服务实启通过 | done |
| T2 | 结构化技能图谱解析、SQLite 持久化与进度面板 | `parseSkillMapFromMarkdown` 支持中/英技能图谱解析；SQLite 平滑迁移新增 `skill_map_json`；新增 `SkillMapBar` 实时进度条与展开抽屉，侧边栏同步展示掌握度百分比 | `server.test.ts` 第 5 项单测通过（中文 58% / 3 项子技能 + focus 解析与 SQLite 持久化） | done |
| T3 | 首轮前模型探测 + SSE 断线/刷新流式恢复 | 新增 `POST /api/agents/:id/probe` 与 `AcpAgentAdapter.probeModels`；`AgentOrchestrator` 维护 `activeTurns` 并在 `GET /api/sessions/:id` 及 SSE 订阅时回放 `turn_snapshot` | 实机探测 `antigravity: 20 models`, `opencode: 27 models`；`server.test.ts` 验证进行中 turn 重连恢复 `turn_snapshot` | done |
| T4 | 可拖拽分栏 + 会话重命名 / 防误删确认 / 导出 Markdown 笔记 | 桌面端 Tutor 与 Lab 之间新增 `role="separator"` 拖拽手柄并持久化宽度；侧边栏支持内联重命名、内联删除二次确认；Tutor 顶栏支持一键导出 `.md` 学习笔记 | `tsc` + `vite build` + Chromium 实测 `hasResizeHandle: true`，0 报错 | done |
| T5 | 前端包体优化（按需代码高亮 + Vite 分包） | `MarkdownMessage.tsx` 按需注册 18 种核心开发语言；`vite.config.ts` 配置 `manualChunks`（`vendor`/`xterm`/`markdown`/`unkernel`） | `vite build`：主业务包 `index.js` 从 **1,978.9 kB (gzip 621.5 kB)** 降至 **75.5 kB (gzip 23.6 kB)**，`markdown.js` 降至 410.8 kB | done |
| T6 | 全链路真机回归验证 + 写入 `handoff.md` | 完整构建、`5/5` 后端单测全绿、Chromium 159 实测中文 UI + 首轮前 20 模型下拉 + 分栏手柄 + Unkernel Alpine Live（0 console errors）；写入最新 `handoff.md` | `tsc` + `vite build` + `5/5 tests` + Chromium E2E 全部 exit 0 | done |
