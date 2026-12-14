# Review — Socratic Lab — 2026-12-14

- **审查基线**：`761095e`（`chore: baseline before orch-ship`）
- **规格来源**：[00-brief.md](./00-brief.md)、[02-competition.md](./02-competition.md)、[03-tasks.md](./03-tasks.md)（仓库无独立规范文件，Standards 轴采用 Fowler 代码坏味道基线 + 正确性/安全性检查）
- **审查方式**：两个独立只读子代理并行审查（Standards 轴 vs Spec 轴），结果分别分诊并按根因修复。

---

## Standards 轴

### Findings & Dispositions
| # | 级别 | 发现 | 处置 | 根因修复说明 |
| --- | --- | --- | --- | --- |
| S1 | Hard Bug | `App.tsx` 中 `getSession()` 与 `subscribeSessionEvents()` 并发竞态，慢返回的 `getSession` 会覆盖最新 SSE 流甚至把已完成 turn 还原为进行中草稿 | **已修复** | 改为先 `getSession()` 完成状态水合后再建立 SSE 订阅，并抽离单一 `applyTurnSnapshot` 辅助函数（同步消除重复映射代码） |
| S2 | Hard Bug | `AcpAgentAdapter.probeModels` 并发调用会创建多个冗余 `session/new` | **已修复** | 新增 `probePromise` 合并并发请求，并在 `finally` 中安全关闭探测会话；补充并发收敛单测 |
| S3 | Hard Bug | `handleRenameSession`（及新建/删除）未捕获异常，失败时静默 unhandled rejection | **已修复** | 统一包裹 `try/catch` 并将错误显示到 `errorBanner` |
| S4 | Hard Bug | `parseSkillMapFromMarkdown` 在单条回复出现两张图谱时拼接重复行，导致 `SkillMapBar` React key 冲突 | **已修复** | 遇到新 `Topic:`/`主题：` 时重置当前候选并取最新完整图谱、按技能名去重；`SkillMapBar` 使用复合 key；补充回归单测 |
| S5 | Judgement Call | `App.tsx` 承担了 Markdown 导出、拖拽尺寸等偏杂职责 | **部分修复 / 其余记录** | 已将导出逻辑抽离为独立模块 `src/web/utils/exportNotes.ts`（并修复 `\|` 与嵌套代码块转义）；`App.tsx` 其余状态编排暂保持单文件避免过度拆分 |
| S6 | Judgement Call | `TutorPane.tsx` 通过下标 `SOCRATIC_QUICK_ACTIONS[0]` 取进度指令 | **已修复** | 改为按 `id === 'progress'` 查找 |
| S7 | Judgement Call | `Sidebar.tsx` 重命名/删除按钮仅 `group-hover` 显示，触屏与键盘不可达 | **已修复** | 改为移动端常显、桌面端支持 `group-hover` 与 `group-focus-within` |

---

## Spec 轴

### Findings & Dispositions
| # | 类别 | 发现（引用规格） | 处置 | 修复说明 |
| --- | --- | --- | --- | --- |
| P1 | Missing | `02-competition.md:30` 要求「快速新建/重置练习场景」，但终端仅有清空整个 IndexedDB 磁盘 | **已修复** | 在 `TerminalLab.tsx` 工具栏新增「新场景 / Fresh Lab」按钮，一键重建干净 `~/sandbox` 且保留所有已安装工具包 |
| P2 | Partial | `00-brief.md:6` 要求「中英文无缝切换」，但 Markdown 导出文案与默认图谱标题硬编码英文 | **已修复** | `buildMarkdownExport` 与 `parseSkillMapFromMarkdown` 全面支持 `zh`/`en` 双语输出；补充回归单测 |
| P3 | Bug | `02-competition.md:26` 要求首轮前准确选模型，但 `TutorPane.tsx` 下拉框回退 `availableModels[0]` 而非 `currentAgent.defaultModelId`，导致展示与实际默认模型不一致且无法选中第 0 项 | **已修复** | 下拉框值改为 `session?.modelId ?? currentAgent?.defaultModelId ?? availableModels[0]?.id ?? ''` |
| P4 | Bug | `02-competition.md:27` SSE 断线恢复竞态（同 S1） | **已修复** | 见 S1 |
| P5 | Bug | `00-brief.md:6` 要求桌面布局无瑕疵，但拖拽分栏上限固定 `860px` 未按视口扣减侧边栏与 Tutor 最小宽度，`1024px` 屏幕会挤压聊天区 | **已修复** | 新增 `clampLabWidth`（动态预留侧边栏 `256px` + Tutor 最小 `360px`），并监听 `window.resize` 自动收敛 |
| P6 | Bug | `SkillMapBar.tsx` 隐藏了 focus 技能的 `note`；侧边栏触屏不可达（同 S4/S7） | **已修复** | 解析器剥离冗余 `当前重点` 前缀后，`SkillMapBar` 同步显示聚焦子技能的实质说明 |

- **Scope Creep**：无。

---

## Verification Evidence（修复后全量复验）
- **Typecheck & Build**：`tsc --noEmit`、`tsc -p tsconfig.server.json`、`vite build` 全部退出码 0（`index.js` 77.4 kB / gzip 24.2 kB）。
- **Unit & Pinning Tests**：`node --test --import tsx src/server/__tests__/server.test.ts` **7/7 全部通过**（含 2 项新增回归单测：多图谱去重 + 双语安全 Markdown 导出；并发 `probeModels` 收敛为 1 次 `session/new`）。
- **Real Browser Verification（Chromium 159 @ 1024×768）**：
  - `tutorWidth: 354px`（分栏不再挤压聊天区）
  - `hasFreshSandbox: true`（「新场景」按钮可见）
  - `selectedModel: 'gemini-4-neon-high'`（20 个模型准确选中后端默认模型）
  - `ERRORS: []`（控制台 0 报错）
