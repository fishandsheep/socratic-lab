# Tasks — Socratic Lab — 2026-12-14

依据 [00-brief.md](./00-brief.md)、[01-state.md](./01-state.md) 与 [02-competition.md](./02-competition.md) 生成。每个任务均需通过实测验证后才标记为 `done`。

| ID | Task | Done looks like | Verification | Status |
| --- | --- | --- | --- | --- |
| T1 | Git 基线初始化 + `.env` 自动加载 | 初始化本地 git 仓库建立基线 commit；`src/server/index.ts` 启动时静默调用 `process.loadEnvFile` 自动加载 `.env` | `git log -1` + 单测/构建验证 | in_progress |
| T2 | 结构化技能图谱解析、SQLite 持久化与进度面板 | 解析导师输出的 `0–5` 技能图谱（总进度 + 子技能等级/焦点），通过平滑 schema 迁移持久化到 `sessions.skill_map_json`，在 Tutor 顶部展示紧凑进度条与可展开技能面板 | 解析与 DB 持久化单测 + Chromium 渲染验证 | pending |
| T3 | 首轮前模型探测 + SSE 断线/刷新流式恢复 | 支持在不发消息前按需探测 Agent 模型列表；`AgentOrchestrator` 缓存进行中 turn 的文本/思考/工具调用草稿，刷新或 SSE 重连时自动恢复 | 后端 in-flight 恢复单测 + 实机 `agy`/`opencode` 探测验证 | pending |
| T4 | 可拖拽分栏 + 会话重命名 / 防误删确认 / 导出 Markdown 笔记 | 桌面端 Tutor 与 Lab 可拖拽调宽并记住宽度；侧边栏支持内联重命名、删除二次确认、一键导出 `.md` 学习笔记 | `tsc` + `vite build` + Chromium 交互验证 | pending |
| T5 | 前端包体优化（按需代码高亮 + Vite 分包） | 替换全量 `highlight.js` 为按需注册核心语言集合，并配置 Vite `manualChunks` 拆分 `xterm` / `markdown` / `react`，大幅降低主 chunk 体积（从 ~1.98 MB 显著下降） | `vite build` 体积对比 + Chromium 高亮无报错 | pending |
| T6 | 全链路真机回归验证 + 写入 `handoff.md` | 完整构建、扩展单测全绿、无头 Chromium 实测中英切换 + 技能面板 + 分栏 + Alpine/Git、`agy acp` 实机模型探测与对话，并输出最新 `handoff.md` | 所有命令 exit 0，Chromium 0 console error | pending |
