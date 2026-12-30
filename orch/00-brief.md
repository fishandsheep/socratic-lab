# Brief — Socratic Lab — 2026-12-14

Goal: 将 Socratic Lab 打磨至个人日常生产可用状态——交互流畅、苏格拉底教学与 Unkernel Linux 实践闭环完整、多 Agent 接入稳定、本地持久化与远程安全访问验证完备。
Finish line:
- 端到端功能完整（Antigravity / OpenCode 真实流式对话，Codex 协议契约完备；Unkernel 浏览器内 Alpine Linux 与工具包可用；Tutor ↔ Terminal 双向联动顺畅；SQLite 历史恢复可靠；远程 HTTPS 鉴权拦截与解锁可靠）。
- 视觉与学习体验打磨到位（中英文无缝切换、技能图谱与练习反馈清晰、桌面与移动端布局无瑕疵）。
- 构建、类型检查、单元测试、真实浏览器端到端验证与代码审查全部收口无阻断问题。
Steps: takeover, outclass, ship, review
Cadence: 每步完成后汇报摘要并等待用户确认（continue / adjust / skip）
Competitors: auto（自动挑选 2–4 个同类标杆产品，如 Codecademy / Exercism / Khanmigo / Replit Agent + 浏览器沙箱学习平台）
Permissions: 允许合理质疑现有设计、重构或精简低价值代码，所有结构性调整均记录原因。
Environment: 自动探测本机运行与验证环境（Node、本地 Agent CLI、Chromium、网络与服务能力）。
Artifacts: language 中文, detail 精炼（concise）
Open questions: 待 takeover 盘点与 outclass 竞品对标后细化高价值迭代项。

---

## Iteration 2 — 个性化苏格拉底学习闭环（2026-12-18）

Goal: 一次性落地 6 项学习体验升级：
1. 新建会话页「AI 换一批主题」（方案 A：调用当前默认 AI 实时生成新一批聚焦概念，支持可选领域词，本地列表作首屏与降级，缓存于 `localStorage`）。
2. 主题粒度裁剪为聚焦单点概念（如将 HTTPS / TLS 证书 / 密码学拆为独立概念）+ 学完后推荐关联/进阶概念卡并一键开新会话。
3. 苏格拉底模式下仅对“明显在学习某个概念”的首轮对话触发简短概念破冰（是什么 / 由来 / 解决什么问题）。
4. 破冰后提供内联理解深度选择（简单了解 / 中等掌握 / 深入了解，带全局默认深度），后端控轮次与教学深度。
5. 个人资料（学习者画像：小学生 / 中学生 / 大学生 / 自学新手 / 资深工程师 / 自定义 + 背景备注）。
6. AI 导师人设（表达风格：白话易懂 / 干练简洁 / 丰富生动 / 严谨深入 / 自定义 + 风格备注），与个人资料同屏持久化并实时注入。

## 2026-12-30 · 界面打磨

本轮按用户指定的 https://knowns-ui.com/ 对照工作台，丰富语义图标，改善层次和交互动效，保留原有深浅主题。沿用四阶段，按本次 orch 默认连续执行，中文记录。验收覆盖桌面、手机、双主题、减弱动态效果、构建、类型和测试。保留已有穿透优化，不改变教学和认证逻辑。
