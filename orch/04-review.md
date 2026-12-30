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

---

# Review — Iteration 2（个性化苏格拉底学习闭环）— 2026-12-18

- **审查基线**：`1faf506`（`feat: add interactive visual concept engine...`）
- **规格来源**：[00-brief.md](./00-brief.md)（Iteration 2）与批准后的 `implementation_plan.md`；Standards 轴以 `README.md` 与 Fowler 代码坏味道基线为依据。
- **审查方式**：并行启动 Standards 与 Spec 两个独立只读子代理，分轴汇总、全量分诊并按根因修复。

## Standards 轴
| # | 级别 | 发现 | 处置 | 根因修复说明 |
| --- | --- | --- | --- | --- |
| S2-1 | Hard Bug | `registry.ts` 主题 ID 清洗后非 ASCII 会变成 `---` 且未对 `id` 去重，可能导致 React key 冲突 | **已修复** | 清洗后剥离首尾 `-`、空值回退时间戳 ID 并新增 `seenIds` 去重；补充 pinning 单测 |
| S2-2 | Hard Bug | `App.tsx` `handleSelectDepth` 缺少防重入锁与目标 `sessionId` 绑定，双击会触发 409 并污染 `draftInput` | **已修复** | 新增 `confirmingDepthRef` + `confirmingDepth` 禁用态，`sendMessageInternal` 支持 `targetSessionId` 与 `preserveDraftOnError` |
| S2-3 | Hard Bug | `ProfileModal` 保存失败时错误仅渲染在底层 `errorBanner`，被弹窗遮挡 | **已修复** | 为 `ProfileModal` 增加 `error` 内联错误条并同步弹出 Toast |
| S2-4 | Hard Bug | `exportNotes.ts` 清洗 `depth-picker`/`next-concepts` 未先调用 `normalizeMarkdownFences`，单行/粘连围栏会泄漏原始 JSON | **已修复** | 先调用 `normalizeMarkdownFences` 再清洗转换；补充 pinning 单测 |
| S2-5 | Hard Bug | `DepthPickerCard.tsx` `defaultDepth || spec.defaultDepth` 导致 `spec.defaultDepth` 不可达 | **已修复** | 改为 `spec.defaultDepth`（解析器已回退 `defaultDepth`） |
| S2-6 | Hard Bug | `TutorPane.tsx` 向下展开的深度菜单误用 `ui-popover-up` | **已修复** | 改为 `ui-popover-down` |
| S2-7 | Hard Bug | `app.ts` `PATCH /sessions/:id` 用 `if (body.learningDepth && ...)` 放过了空字符串 `""` | **已修复** | 改为 `body.learningDepth !== undefined && !VALID_DEPTH_SET.has(...)` 返回 400；补充 pinning 单测 |
| S2-8 | Standard Breach | `README.md` 规范要求元信息字号 `≥ 12px` 且动画遵循 `prefers-reduced-motion` | **已修复** | 全部新增/修改组件中的 `text-[10px]`/`text-[11px]` 升级为 `text-xs`；`CardLoadingSkeleton` 接入 `usePrefersReducedMotion()` |
| S2-9 | Judgement Call | 跨文件重复定义 5 字段画像类型、重复 `STARTER_TOPICS.map`、重复 JSON 清洗逻辑 | **已修复** | 抽离共享 `UserProfileInput`、`mapStarterTopicsToItems` 与 `parseTolerantJson`；`socratic.ts` 文件拆分与 `markdownStabilizer.ts` 状态枚举重构留作后续低风险整理 |

## Spec 轴
| # | 类别 | 发现 | 处置 | 修复说明 |
| --- | --- | --- | --- | --- |
| P2-1 | Missing | `socratic.ts` Stage 0 阶段未同步输出 `depth` 指导，导致首轮排障问题跳过 Stage 0 时缺少深度/轮次约束 | **已修复** | `buildLearningContextLines` 在 `awaiting_concept_intro` 时同样注入 `depth` 完整指导；补充 pinning 单测 |
| P2-2 | Bug / Scope | 欢迎页无活跃会话时渲染了顶栏深度下拉，与卡片默认深度产生潜在冲突 | **已修复** | 仅在 `session && activeTutorMode === 'socratic'` 时渲染顶栏深度切换，且 `default_depth` 与会话初始深度一致 |
| P2-3 | Bug | `registry.ts` 用 `priorMessages.length > 0` 自动锁定 `depthConfirmed`，首轮失败重试会提前跳过破冰阶段 | **已修复** | 改为检测 `priorMessages.some(m => m.role === 'assistant')`；补充 pinning 单测 |
| P2-4 | Bug | 移动端 `< lg` 顶栏与 `TutorPane` 顶栏同时显示「学习设置」按钮（重复） | **已修复** | `TutorPane` 桌面按钮增加 `hidden lg:inline-flex`，移动端仅显示 1 个入口 |
| P2-5 | Bug | 点选主题卡、深度卡、关联概念卡时未跳过旧终端输出附带逻辑，可能把旧会话终端上下文带入新概念 | **已修复** | `sendMessageInternal` 增加 `skipTerminalContext: true` 并应用于以上三处入口 |

## Verification Evidence（修复后全量复验）
- **Typecheck & Build**：`tsc --noEmit`、`vite build`、`tsc -p tsconfig.server.json` 全部退出码 0（`index.js` 176.1 kB / gzip 52.0 kB）。
- **Automated Tests**：`node --test --import tsx src/server/__tests__/*.test.ts` **28/28 全部通过**（含 4 项本轮新增功能测试 + 1 项 4 合 1 审查回归 pinning 测试）。
- **Real Browser Verification（Chromium Headless，桌面 1280×800 + 移动 390×844）**：
  - 桌面欢迎页：`visibleProfileBtns: 1`、`depthBtnOnWelcome: 0`、`hasTls: true`、`hasRefresh: true`
  - 移动端欢迎页：`visibleProfileBtns: 1`（重复按钮已消除）
  - 活跃会话页：`depthBtnInActiveSession: 1`、`hasDepthCard: true`、`hasNextConcepts: true`、`leaksRawJson: false`、`pageErrors: []`

## 2026-12-30 · 工作台 UI
基线为 7a36450，本轮范围为组件、workspace.css 与 UI 测试，保留此前未提交的穿透相关调整。按 00-brief 本轮目标做双轴检查。

### 规范
未发现硬性违规。1 项建议已处理，图标色名复用 VisualTone，避免拼错 CSS 变量。新增 StudyBook.tsx 随本轮文件交付。

### 需求
发现 1 项匹配顺序问题。神经网络先命中普通网络，先补失败用例再修正。缩窄模型关键词，避免 Git 对象模型误用 AI 图标。测试覆盖固定主题、生成主题、历史标题与未知标题。保留原主题色值，未改教学、认证协议。

### 证据
Chromium 1360、390、320 像素宽度验证浅深色、主题展开收起、导师菜单、键盘输入与模型菜单，320 像素开启减弱动画。各宽度工作台与输入工具栏均无横向溢出。一次移动端预检出现 dimensions 报错，后续多轮未复现，保留为观察项。类型、构建与 56 项测试通过。Vite 仍提示按需加载的终端相关大文件。公网只验证登录页，不经 HTTP 传令牌。
