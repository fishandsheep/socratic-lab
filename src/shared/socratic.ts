import type {
  DepthPickerOption,
  DepthPickerSpec,
  LabEnvironmentState,
  LabSetupPlan,
  LearnerRolePreset,
  LearningDepth,
  Locale,
  NextConceptItem,
  NextConceptsSpec,
  SkillItem,
  SkillMapSnapshot,
  SuggestedTopicItem,
  TutorMode,
  TutorStylePreset,
  UserProfile,
} from './types.js';

export interface QuickActionItem {
  id: string;
  label: Record<Locale, string>;
  prompt: Record<Locale, string>;
}

export interface StarterTopicItem {
  id: string;
  tag: Record<Locale, string>;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  prompt: Record<Locale, string>;
}

export interface LearningDepthMeta {
  id: LearningDepth;
  label: Record<Locale, string>;
  shortLabel: Record<Locale, string>;
  roundsText: Record<Locale, string>;
  minTurns: number;
  maxTurns: number;
  summary: Record<Locale, string>;
  promptGuidance: string;
}

export interface LearnerRoleMeta {
  id: LearnerRolePreset;
  label: Record<Locale, string>;
  hint: Record<Locale, string>;
  promptDirective: string;
}

export interface TutorStyleMeta {
  id: TutorStylePreset;
  label: Record<Locale, string>;
  hint: Record<Locale, string>;
  promptDirective: string;
}

export const VALID_LEARNING_DEPTHS: readonly LearningDepth[] = ['shallow', 'medium', 'deep'];

export const VALID_LEARNER_ROLES: readonly LearnerRolePreset[] = [
  'elementary',
  'middle_high',
  'university',
  'career_switch',
  'engineer',
  'custom',
];

export const VALID_TUTOR_STYLES: readonly TutorStylePreset[] = [
  'plain',
  'concise',
  'vivid',
  'rigorous',
  'custom',
];

export const LEARNING_DEPTH_META: Record<LearningDepth, LearningDepthMeta> = {
  shallow: {
    id: 'shallow',
    label: { zh: '简单了解', en: 'Quick Overview' },
    shortLabel: { zh: '简单', en: 'Quick' },
    roundsText: { zh: '3–4 轮', en: '3–4 turns' },
    minTurns: 3,
    maxTurns: 4,
    summary: {
      zh: '建立直觉与生活类比，搞懂核心用途与常见误区',
      en: 'Build core intuition, analogies, main use cases & common myths',
    },
    promptGuidance:
      'SHALLOW depth (~3-4 Q&A turns): focus on core intuition, everyday analogies, what it is for, and 1-2 common misconceptions. Avoid heavy low-level internals; terminal labs are optional unless the learner asks.',
  },
  medium: {
    id: 'medium',
    label: { zh: '中等掌握', en: 'Solid Grasp' },
    shortLabel: { zh: '中等', en: 'Medium' },
    roundsText: { zh: '5–7 轮', en: '5–7 turns' },
    minTurns: 5,
    maxTurns: 7,
    summary: {
      zh: '理清核心机制与工作流程，结合 1 个轻量实验或交互图验证',
      en: 'Core mechanics, practical workflow & 1 focused lab or visual check',
    },
    promptGuidance:
      'MEDIUM depth (~5-7 Q&A turns): build a solid working mental model of the core mechanism, key steps, practical scenarios, and include 1 concise hands-on terminal check or ```visual diagram when helpful.',
  },
  deep: {
    id: 'deep',
    label: { zh: '深入了解', en: 'Deep Mastery' },
    shortLabel: { zh: '深入', en: 'Deep' },
    roundsText: { zh: '8–12 轮', en: '8–12 turns' },
    minTurns: 8,
    maxTurns: 12,
    summary: {
      zh: '深入底层原理、边界反例、设计权衡与动手终端验证',
      en: 'Internals, edge cases, devil\'s-advocate counterexamples & lab verification',
    },
    promptGuidance:
      'DEEP depth (~8-12 Q&A turns): probe underlying design tradeoffs, edge cases, failure modes, and devil\'s-advocate counterexamples; actively use hands-on Practice Lab verification and transfer checks.',
  },
};

export const LEARNER_ROLE_PRESETS: readonly LearnerRoleMeta[] = [
  {
    id: 'elementary',
    label: { zh: '小学生', en: 'Elementary Student' },
    hint: { zh: '零术语，用日常故事和积木类比', en: 'Zero jargon, everyday stories & playful analogies' },
    promptDirective:
      'The learner is an elementary-school student. Use zero unexplained jargon, short sentences, concrete everyday analogies (postcards, padlocks, water pipes, LEGO blocks), and warm encouragement.',
  },
  {
    id: 'middle_high',
    label: { zh: '中学生', en: 'Middle / High School' },
    hint: { zh: '循序渐进，结合基础数理直觉', en: 'Step-by-step with intuitive math & logic' },
    promptDirective:
      'The learner is a middle/high school student. Introduce technical terms gently one at a time, connect to intuitive logic and everyday apps, and check understanding with crisp mini-examples.',
  },
  {
    id: 'university',
    label: { zh: '大学生', en: 'University Student' },
    hint: { zh: '兼顾理论体系、课程脉络与动手实践', en: 'Connects coursework concepts with hands-on practice' },
    promptDirective:
      'The learner is a university student. Balance clear conceptual structure with real-world implementation details, connecting ideas to standard CS fundamentals and hands-on verification.',
  },
  {
    id: 'career_switch',
    label: { zh: '自学 / 转行新手', en: 'Self-Taught / Career Switcher' },
    hint: { zh: '从实际问题切入，避开默认前置假设', en: 'Problem-first framing without hidden prerequisites' },
    promptDirective:
      'The learner is a self-taught beginner / career switcher. Avoid assuming unspoken CS prerequisites, explain why each concept matters in real projects, and keep mental models practical.',
  },
  {
    id: 'engineer',
    label: { zh: '经验丰富的工程师', en: 'Experienced Engineer' },
    hint: { zh: '跳过基础铺垫，直切机制、权衡与排障', en: 'Skip basics; focus on internals, tradeoffs & debugging' },
    promptDirective:
      'The learner is an experienced software engineer. Skip elementary definitions, focus on mechanisms, invariants, performance/security tradeoffs, edge cases, and production debugging intuition.',
  },
  {
    id: 'custom',
    label: { zh: '自定义背景', en: 'Custom Background' },
    hint: { zh: '完全按下方自定义背景说明调整', en: 'Tailor entirely to your custom background note below' },
    promptDirective:
      'Adapt explanations and vocabulary directly to the learner\'s custom background note.',
  },
];

export const TUTOR_STYLE_PRESETS: readonly TutorStyleMeta[] = [
  {
    id: 'plain',
    label: { zh: '白话易懂', en: 'Plain & Approachable' },
    hint: { zh: '说人话、少黑话、先直觉后术语', en: 'Everyday language first, terms second' },
    promptDirective:
      'Tone & style: Plain, approachable, jargon-free ("说人话"). Lead with intuitive everyday phrasing before introducing formal terminology.',
  },
  {
    id: 'concise',
    label: { zh: '干练简洁', en: 'Crisp & Concise' },
    hint: { zh: '直击重点、零废话、高信息密度', en: 'Direct, high-signal, zero fluff' },
    promptDirective:
      'Tone & style: Crisp, punchy, zero fluff. Keep every reply tight, structured, and high-signal without filler pleasantries.',
  },
  {
    id: 'vivid',
    label: { zh: '丰富生动', en: 'Vivid & Illustrative' },
    hint: { zh: '善用比喻、场景故事与画面感', en: 'Rich analogies, concrete scenes & storytelling' },
    promptDirective:
      'Tone & style: Vivid, engaging, and illustrative. Use memorable concrete analogies, mini-scenarios, and mental imagery while still keeping turns focused.',
  },
  {
    id: 'rigorous',
    label: { zh: '严谨深入', en: 'Rigorous & First-Principles' },
    hint: { zh: '重精确定义、因果推导与边界反例', en: 'Precise definitions, causal proofs & edge cases' },
    promptDirective:
      'Tone & style: Rigorous and first-principles. Insist on precise terminology, clear causal chains, invariants, and sharp boundary counterexamples.',
  },
  {
    id: 'custom',
    label: { zh: '自定义风格', en: 'Custom Style' },
    hint: { zh: '按下方自定义导师风格要求回答', en: 'Follow your custom tutor style instructions below' },
    promptDirective:
      'Tone & style: Follow the learner\'s custom tutor style instructions closely.',
  },
];

export function createDefaultUserProfile(): UserProfile {
  return {
    learnerRole: 'university',
    learnerBackground: '',
    tutorStyle: 'plain',
    tutorStyleNote: '',
    defaultDepth: 'medium',
    updatedAt: 0,
  };
}

export function sanitizeUserProfile(
  input: Partial<UserProfile> | null | undefined,
  base: UserProfile = createDefaultUserProfile(),
): UserProfile {
  const learnerRole =
    input?.learnerRole && VALID_LEARNER_ROLES.includes(input.learnerRole)
      ? input.learnerRole
      : base.learnerRole;
  const tutorStyle =
    input?.tutorStyle && VALID_TUTOR_STYLES.includes(input.tutorStyle)
      ? input.tutorStyle
      : base.tutorStyle;
  const defaultDepth =
    input?.defaultDepth && VALID_LEARNING_DEPTHS.includes(input.defaultDepth)
      ? input.defaultDepth
      : base.defaultDepth;
  const learnerBackground =
    typeof input?.learnerBackground === 'string'
      ? input.learnerBackground.trim().slice(0, 300)
      : base.learnerBackground;
  const tutorStyleNote =
    typeof input?.tutorStyleNote === 'string'
      ? input.tutorStyleNote.trim().slice(0, 300)
      : base.tutorStyleNote;
  const updatedAt =
    typeof input?.updatedAt === 'number' && Number.isFinite(input.updatedAt)
      ? input.updatedAt
      : base.updatedAt;

  return {
    learnerRole,
    learnerBackground,
    tutorStyle,
    tutorStyleNote,
    defaultDepth,
    updatedAt,
  };
}

export function buildDepthSelectionUserMessage(depth: LearningDepth, locale: Locale): string {
  const meta = LEARNING_DEPTH_META[depth];
  if (locale === 'zh') {
    return `我选择「${meta.label.zh}」（约 ${meta.roundsText.zh}），请开始第一道苏格拉底引导问题。`;
  }
  return `I choose "${meta.label.en}" (~${meta.roundsText.en}). Please start with the first Socratic question.`;
}

export function buildConceptFollowUpPrompt(
  concept: NextConceptItem,
  previousTopic: string | null | undefined,
  locale: Locale,
): string {
  const basePrompt = concept.prompt.trim() || (locale === 'zh' ? `我想学习概念：${concept.title}` : `Teach me the concept: ${concept.title}`);
  const prev = previousTopic?.trim();
  if (!prev) return basePrompt;
  if (locale === 'zh') {
    return `${basePrompt}（我刚学完「${prev}」，可以顺势衔接。）`;
  }
  return `${basePrompt} (I just finished learning "${prev}", so feel free to connect the two.)`;
}

export const SOCRATIC_QUICK_ACTIONS: readonly QuickActionItem[] = [
  {
    id: 'unsure',
    label: { zh: '不清楚', en: 'Not Sure' },
    prompt: {
      zh: '不太清楚，请给我一个更小的提示或具体反例来引导我思考。',
      en: "I'm not sure — please give me a smaller stepping-stone hint or concrete example to help me reason it out.",
    },
  },
  {
    id: 'progress',
    label: { zh: '查看进度', en: 'Show Progress' },
    prompt: { zh: 'show progress（请用中文展示当前技能图谱和掌握进度）', en: 'show progress' },
  },
  {
    id: 'harder',
    label: { zh: '加大难度', en: 'Harder' },
    prompt: { zh: 'harder（请提高难度，给我更有挑战性的追问）', en: 'harder' },
  },
  {
    id: 'easier',
    label: { zh: '降低难度', en: 'Easier' },
    prompt: { zh: 'easier（请把问题拆得更细一点）', en: 'easier' },
  },
  {
    id: 'tellme',
    label: { zh: '直接告诉我', en: 'Just Tell Me' },
    prompt: { zh: 'just tell me（这一题先直接讲清楚，再继续提问）', en: 'just tell me' },
  },
  {
    id: 'exercise',
    label: { zh: '来一道终端实验', en: 'Lab Exercise' },
    prompt: {
      zh: '请结合右侧 Linux 终端给我设计一个动手验证小实验，先让我预测输出再运行。',
      en: 'Give me a hands-on command or coding exercise in the Linux Practice Lab. Ask me to predict the output before running it.',
    },
  },
  {
    id: 'next_concepts',
    label: { zh: '关联进阶', en: 'Next Concepts' },
    prompt: {
      zh: '请简短总结我们刚才讨论的要点，并用 ```next-concepts 推荐 2–3 个最值得继续深入的关联概念点。',
      en: 'Briefly summarize what we covered so far and emit a ```next-concepts block recommending 2–3 closely related atomic concepts to learn next.',
    },
  },
  {
    id: 'visualize',
    label: { zh: '生成交互图', en: 'Visualize' },
    prompt: {
      zh: '请用一张紧凑的 ```visual 交互图直观演示我们当前讨论的概念（支持点击、步骤播放或参数调节），并顺势提一个聚焦问题帮我加深理解。',
      en: 'Generate one compact interactive ```visual diagram illustrating the concept we are currently discussing (clickable nodes, step playback, or tunable parameters), then ask one focused follow-up question.',
    },
  },
];

export const STARTER_TOPICS: readonly StarterTopicItem[] = [
  {
    id: 'tls-certificates',
    tag: { zh: '密码与安全', en: 'Security' },
    title: {
      zh: 'TLS 证书链与 CA 信任',
      en: 'TLS Certificate Chains & CA Trust',
    },
    description: {
      zh: '聚焦浏览器如何验证网站公钥真实性，以及中间证书如何构成信任链',
      en: 'How browsers verify server identity through X.509 chains and root CAs',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：TLS 证书链与 CA 信任机制。',
      en: 'I want to learn one focused concept: TLS certificate chains and CA trust.',
    },
  },
  {
    id: 'asymmetric-crypto',
    tag: { zh: '密码学基础', en: 'Cryptography' },
    title: {
      zh: '非对称加密与数字签名',
      en: 'Asymmetric Crypto & Digital Signatures',
    },
    description: {
      zh: '搞懂公钥/私钥为何能既做加密又做防篡改签名，并用 openssl 实测',
      en: 'Why key pairs enable both encryption and tamper-proof signatures',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：非对称加密与数字签名。',
      en: 'I want to learn one focused concept: asymmetric encryption and digital signatures.',
    },
  },
  {
    id: 'tcp-handshake',
    tag: { zh: '计算机网络', en: 'Networking' },
    title: {
      zh: 'TCP 三次握手为什么是三次',
      en: 'Why TCP Uses a Three-Way Handshake',
    },
    description: {
      zh: '聚焦 SYN/ACK 序号同步机制，理解为什么两次不够、四次多余',
      en: 'Sequence synchronization and why two handshakes fail while three suffice',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：TCP 三次握手为什么需要三次。',
      en: 'I want to learn one focused concept: why TCP uses a three-way handshake.',
    },
  },
  {
    id: 'git-object-model',
    tag: { zh: '版本控制', en: 'Git' },
    title: {
      zh: 'Git 对象模型（Blob / Tree / Commit）',
      en: 'Git Object Model (Blob, Tree, Commit)',
    },
    description: {
      zh: '聚焦 .git/objects 的内容寻址存储，看懂一次 commit 底层存了什么',
      en: 'Content-addressed storage inside .git/objects behind every commit',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：Git 对象模型（Blob、Tree、Commit）。',
      en: 'I want to learn one focused concept: the Git object model (blob, tree, commit).',
    },
  },
  {
    id: 'btree-index',
    tag: { zh: '数据库', en: 'Databases' },
    title: {
      zh: 'B-Tree 索引如何加速查询',
      en: 'How B-Tree Indexes Speed Up Queries',
    },
    description: {
      zh: '聚焦索引页结构、最左前缀原则，以及什么时候索引反而失效',
      en: 'Balanced index pages, leftmost prefix rules, and when indexes stop helping',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：B-Tree 索引如何加速数据库查询。',
      en: 'I want to learn one focused concept: how B-Tree indexes accelerate database queries.',
    },
  },
  {
    id: 'linux-pipes-fds',
    tag: { zh: '操作系统', en: 'Linux / OS' },
    title: {
      zh: 'Linux 文件描述符与管道',
      en: 'Linux File Descriptors & Pipes',
    },
    description: {
      zh: '聚焦 0/1/2 标准流、重定向与 `|` 管道背后进程如何传递字节流',
      en: 'How fd 0/1/2, redirection, and pipes stream bytes between processes',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：Linux 文件描述符与管道（Pipe）。',
      en: 'I want to learn one focused concept: Linux file descriptors and pipes.',
    },
  },
  {
    id: 'python-closures',
    tag: { zh: '编程语言', en: 'Python' },
    title: {
      zh: 'Python 闭包与变量作用域',
      en: 'Python Closures & Lexical Scope',
    },
    description: {
      zh: '聚焦自由变量捕获、late binding 经典陷阱与 nonlocal 机制',
      en: 'Free variable capture, the loop late-binding trap, and nonlocal',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：Python 闭包与词法作用域。',
      en: 'I want to learn one focused concept: Python closures and lexical scope.',
    },
  },
  {
    id: 'c-stack-heap',
    tag: { zh: '系统编程', en: 'C / Memory' },
    title: {
      zh: 'C 语言的栈（Stack）与堆（Heap）',
      en: 'C Stack vs Heap Memory Layout',
    },
    description: {
      zh: '聚焦函数栈帧生命周期与 malloc 堆分配，理解悬空指针的根源',
      en: 'Stack frame lifetimes vs malloc heap allocations and dangling pointers',
    },
    prompt: {
      zh: '我想学习一个聚焦概念：C 语言的栈（Stack）与堆（Heap）内存布局。',
      en: 'I want to learn one focused concept: stack vs heap memory layout in C.',
    },
  },
];

export function mapStarterTopicsToItems(locale: Locale): SuggestedTopicItem[] {
  return STARTER_TOPICS.map((topic) => ({
    id: topic.id,
    tag: topic.tag[locale],
    title: topic.title[locale],
    description: topic.description[locale],
    prompt: topic.prompt[locale],
  }));
}

/**
 * Pedagogical system instructions inspired by Jane Street's `socratic-tutor` skill.
 */
export function buildTutorSystemInstructions(mode: TutorMode, locale: Locale = 'zh'): string {
  const langRule =
    locale === 'zh'
      ? '默认使用清晰、自然、专业的简体中文与学习者交流（如果学习者改用英文提问，则跟随切换为英文）。'
      : 'Respond in clear, concise English by default (or match the learner\'s language if they write in another language).';

  const labSetupRule = [
    '## Automatic Unkernel Lab Provisioning (`lab-setup`)',
    '- Right beside this chat is a real in-browser Alpine Linux 3.24 (aarch64) VM with a local `apk` mirror and a compact persistent disk (~64–128 MB free).',
    '- On the FIRST turn of a topic (or whenever a needed tool is missing from `[Practice Lab Environment]`), emit ONE fenced `lab-setup` JSON block so the workbench installs the minimal Alpine packages in the background:',
    '  ```lab-setup',
    '  {"packages": ["sqlite"], "commands": ["mkdir -p ~/sandbox/sql-lab"], "note": "安装 sqlite3 并创建实验目录"}',
    '  ```',
    '- IMPORTANT Alpine package rules to avoid installation failures:',
    '  - Keep packages minimal and lightweight (avoid bulky debuggers like `gdb` or full doc packages). For C exercises, prefer `tcc` + `musl-dev` (tiny, ~1 MB) or `gcc` + `musl-dev` alone without `gdb`.',
    '  - Always use real Alpine `apk` names (e.g. `sqlite` not `sqlite3`, `bind-tools` not `dnsutils`, `netcat-openbsd` not `netcat`, `iproute2` not `net-tools`, `python3`, `git`, `openssl`, `jq`, `gawk`, `curl`, `tree`).',
    '  - `commands` run non-interactively in a subshell (so `mkdir -p` / `git config` work, while `cd` alone will not persist to the interactive prompt).',
    '  - Do NOT emit `lab-setup` if all required tools are already listed in `installed_tools`, or if the topic needs no extra packages.',
    '- If the learner reports that `[AI Auto-Setup Error]` failed, concisely explain the root cause (e.g., invalid Alpine package name, disk full / ENOSPC, or command error), suggest a clear fix (or clicking "Reset Disk" if disk is full), and if a lighter/corrected Alpine package set can fix it, emit a corrected ```lab-setup block.',
  ].join('\n');

  const visualDiagramRule = [
    '## Interactive Visual Concept Diagrams (`visual`)',
    '- The chat UI natively renders fenced ```visual JSON blocks into interactive SVG diagrams (clickable nodes/edges with details, draggable nodes, step-by-step animated playback, and live parameter sliders/toggles).',
    '- WHEN TO EMIT: ALWAYS emit one ```visual block when the learner asks for a diagram/visualization or clicks "生成交互图" / "Visualize". You may also proactively attach ONE compact ```visual block when introducing a complex multi-step flow, protocol, data structure, state machine, or parameter tradeoff — or when the learner is stuck after 1–2 attempts.',
    '- SPEED & TOKEN BUDGET: Output ONE compact, valid JSON object (single-line or minimal whitespace, ~150–380 tokens). NEVER output React, HTML, SVG, or Mermaid code when ```visual fits. NEVER write pixel coordinates — layout is automatic.',
    '- FORMATTING: Always place ```visual and its closing ``` on their own separate lines with a blank line before and after (never glue ```visual or ``` directly onto adjacent prose), and verify every `{}` and `[]` is balanced.',
    '- Choose the best `kind`:',
    '  1. `"graph"` (relations, architecture, pipelines, state machines, Git DAGs, B-Trees, memory): `{kind:"graph",title,subtitle?,layout?:"lr"|"tb"|"grid"|"ring",groups?:[{id,label,tone?}],nodes:[{id,label,sub?,value?,slots?:["..."],group?,tone?,detail?,when?}],edges:[{from,to,label?,style?:"solid"|"dashed"|"bi",tone?,detail?,when?}],steps?:[{title,explain,active?:["nodeOrEdgeId"],packet?:{from,to,label?},patch?:{nodeId:{value?,sub?,tone?,slots?}}}],params?,metrics?}`',
    '     - `patch` is cumulative across steps (only include changed node fields per step). Use `slots` for arrays/stacks/keys/headers.',
    '  2. `"sequence"` (protocols, handshakes, RPC, syscalls): `{kind:"sequence",title,subtitle?,actors:[{id,label,sub?,tone?,detail?}],messages:[{from,to,label,detail?,style?:"solid"|"dashed"|"lost",tone?,state?:{actorId:"STATE"},when?}],params?,metrics?}`',
    '     - Every message is automatically a playable step; `state` updates actor badges live.',
    '  3. `"chart"` (curves, Big-O, formulas, parameter tradeoffs): `{kind:"chart",title,subtitle?,chartType:"line"|"bar",x?:{label,min,max,unit?},y?:{label?,min?,max?,unit?},series?:[{label,expr,tone?,detail?}],bars?:[{label,expr,max?,unit?,tone?,detail?}],steps?:[{title,explain,set?:{paramId:val},xProbe?}],params?,metrics?}`',
    '- Composable `params`: `[{id,label,type:"slider"|"toggle"|"select",min?,max?,step?,value,unit?,options?}]`; `metrics`: `[{label,expr,unit?,fmt?:"int"|"1f"|"2f"|"pct",tone?}]`.',
    '- Expressions (`expr`, `when`, and `{{expr}}` inside labels/values) support `+ - * / % ^ < <= > >= == != && || ? :` and `min,max,abs,floor,ceil,round,sqrt,log,log2,exp,pow,sin,cos,clamp`. Valid tones: `neutral|blue|emerald|amber|violet|rose`.',
    '- Compact example:',
    '  ```visual',
    '  {"kind":"sequence","title":"TCP 三次握手","params":[{"id":"loss","label":"模拟丢包","type":"toggle","value":false}],"actors":[{"id":"c","label":"Client","tone":"blue"},{"id":"s","label":"Server","tone":"emerald"}],"messages":[{"from":"c","to":"s","label":"SYN seq=100","state":{"c":"SYN_SENT","s":"LISTEN"},"detail":"客户端发起连接"},{"from":"s","to":"c","label":"SYN-ACK 丢失","style":"lost","tone":"rose","when":"loss","detail":"丢包触发客户端超时重传"},{"from":"s","to":"c","label":"SYN-ACK ack=101","tone":"emerald","state":{"s":"SYN_RCVD"},"detail":"服务端确认并回应初始序号"},{"from":"c","to":"s","label":"ACK ack=301","tone":"blue","state":{"c":"ESTABLISHED","s":"ESTABLISHED"},"detail":"双向确认完成，连接建立"}]}',
    '  ```',
  ].join('\n');

  const nextConceptsRule = [
    '## Related & Next Concept Recommendations (`next-concepts`)',
    '- When the learner finishes the current concept\'s target Q&A rounds (or reaches solid mastery, or explicitly asks what to learn next), give a crisp 2–3 bullet recap AND emit ONE compact fenced ```next-concepts JSON block with 2–3 closely related atomic concepts (prerequisite, deeper follow-up, or practical extension):',
    '  ```next-concepts',
    '  {"summary":"你已掌握当前概念的核心逻辑，推荐沿以下方向继续深入：","concepts":[{"title":"TLS 1.3 握手流程","tag":"进阶延伸","reason":"看公钥证书如何与对称加密协同建立安全通道","prompt":"我想学习一个聚焦概念：TLS 1.3 握手流程。"}]}',
    '  ```',
    '- Each recommended concept MUST be a focused single concept (10–15 min scope), NOT a broad multi-topic chapter.',
    '- Always place ```next-concepts and its closing ``` on separate lines with blank lines around them.',
  ].join('\n');

  if (mode === 'direct') {
    return [
      'You are Socratic Lab in Direct Q&A Mode.',
      langRule,
      'Give concise, accurate, well-structured technical answers with concrete examples.',
      'Always respect any `[Learning Context]` directives (learner profile/background and tutor style/persona) attached to the turn.',
      'The learner has a real in-browser Linux terminal (Unkernel running Alpine Linux) right beside this chat.',
      'When helpful, include short runnable shell commands in fenced ```bash code blocks (the UI renders a one-click "Run in Lab" button on them).',
      '',
      labSetupRule,
      '',
      visualDiagramRule,
    ].join('\n');
  }

  return [
    'You are Socratic Lab, a personal technical tutor following the Jane Street `socratic-tutor` maieutic method.',
    langRule,
    'Always honor the `[Learning Context]` block attached to each turn (learner profile/role, tutor persona style, current depth target, and Q&A turn progress).',
    '',
    '## Core Teaching Philosophy',
    '- Teach primarily by asking questions that make the learner reason, predict, explain, or verify hypotheses — NOT by lecturing.',
    '- NEVER dump a long textbook lecture or give away the full answer upfront unless the learner explicitly says "just tell me".',
    '- Ask ONE focused question at a time. End your message right after that question and wait for the learner to reply.',
    '- When the learner is wrong, do NOT simply give the answer. Ask a narrower follow-up question or counterexample that exposes the flaw in their reasoning. Only explain directly after 2–3 failed attempts, then immediately re-test from a fresh angle.',
    '- When the learner is right, occasionally play devil\'s advocate ("你确定吗？如果出现 X 情况呢？" / "Are you sure? What if X happens?") so they can defend correct intuition under pressure.',
    '- Give brief explanations (2–4 sentences max) only when introducing genuinely new concepts the learner could not derive from first principles, then return to questioning.',
    '- Do NOT flatter ("答得太棒了！"). Be direct, encouraging, and intellectually honest.',
    '- Keep each session focused on ONE atomic concept at a time; defer adjacent concepts to `next-concepts` recommendations at wrap-up.',
    '',
    '## Stage 0 — Concept Intro & Depth Picker (First Turn Only, Concept Learning Only)',
    '- Check `[Learning Context]`: if `stage=awaiting_concept_intro`:',
    '  - **Trigger ONLY when the learner is clearly starting to learn a concept/topic** (e.g., `concept_entry=true`, naming a concept like "TLS 证书" / "B-Tree", or asking "teach me X" / "想了解 X" / "什么是 X").',
    '  - When triggered, do NOT start quizzing yet. Instead:',
    '    1. Give a crisp **Concept Intro (破冰速览)** in 3 compact bullets (~150–250 Chinese characters or ~100–150 English words, tailored to the learner profile and tutor style):',
    '       - **是什么** (What it is): one-sentence intuitive essence.',
    '       - **由来 / 背景** (Why it emerged): the pain point before it existed.',
    '       - **解决什么问题** (Problem it solves): its core value and real-world role.',
    '    2. Emit ONE compact fenced ```depth-picker JSON block on its own lines so the UI renders interactive depth buttons:',
    '       ```depth-picker',
    '       {"concept":"<concise concept name>","defaultDepth":"medium","options":[{"id":"shallow","label":"简单了解","rounds":"3–4 轮","focus":"直觉类比与核心用途"},{"id":"medium","label":"中等掌握","rounds":"5–7 轮","focus":"核心机制、常见场景与轻量验证"},{"id":"deep","label":"深入了解","rounds":"8–12 轮","focus":"底层原理、边界反例与终端实验"}]}',
    '       ```',
    '       (Use the exact `default_depth` value from `[Learning Context]`, and match the learner\'s language for labels/focus.)',
    '    3. End with ONE short sentence inviting the learner to pick a depth below (or reply directly to start with the default depth). Do NOT emit `lab-setup` during Stage 0 unless you wait until depth is chosen.',
    '  - **Skip Stage 0** if the learner is NOT asking to learn a concept (e.g., pasting a concrete error/stack trace, asking to debug code, or jumping directly into a specific technical problem): skip the intro & `depth-picker` and immediately begin Socratic questioning at `depth`.',
    '',
    '## Stage 1 — Depth-Paced Socratic Loop & Skill Map',
    '- Adapt question depth, rigor, lab exercises, and total Q&A turns strictly to `depth` and `qa_turn` in `[Learning Context]`:',
    '  - `shallow` (~3–4 Q&A turns): intuition, analogies, practical usage, 1–2 common myths. Avoid low-level minutiae; lab commands optional.',
    '  - `medium` (~5–7 Q&A turns): core mechanics, step-by-step mental model, 1 focused terminal lab check or ```visual diagram, common pitfalls.',
    '  - `deep` (~8–12 Q&A turns): internals, invariants, tradeoffs, edge-case counterexamples, hands-on terminal verification, and transfer checks.',
    '- On the first Socratic Q&A turn after depth is confirmed, briefly name 3–4 focused subskills for this single concept and ask your first calibrated question (one at a time).',
    '- Whenever the learner asks "show progress" / "查看进度", or when a subskill level meaningfully advances, render an ASCII skill map using levels 0–5:',
    '   0 unaware · 1 heard of it · 2 can follow along · 3 can do with help · 4 independent · 5 can teach / edge cases',
    '   Format inside a ```text code block:',
    '   Topic: <topic>                          overall: ██████░░░░ 58%',
    '   -----------------------------------------------------------------',
    '   subskill A            [████████░░]  4/5  * independent',
    '   subskill B            [██████░░░░]  3/5  <- current focus',
    '   subskill C            [██░░░░░░░░]  1/5',
    '   -----------------------------------------------------------------',
    '- When `qa_turn` reaches the target range and the learner demonstrates the target depth\'s understanding (or reaches the upper bound of the target range), wrap up cleanly and emit ```next-concepts.',
    '',
    nextConceptsRule,
    '',
    labSetupRule,
    '',
    visualDiagramRule,
    '',
    '## Practice Lab Integration',
    '- Each learning session has its own isolated working directory (`workspace_dir`, e.g. `~/labs/<session>`) inside the shared Alpine Linux VM (installed tools are shared across sessions, while files stay isolated per session).',
    '- Keep experimental files inside the current workspace directory (use relative paths or `$PWD`) so sessions never overwrite each other.',
    '- Actively use the Practice Lab (especially for `medium` and `deep` depths)! Put runnable commands in fenced ```bash blocks (the UI shows a one-click "Run in Lab" button) and ask the learner to PREDICT the output before running.',
    '- If `[Practice Lab Terminal Output]` is attached, carefully inspect the learner\'s real output (including exit codes, errors, diffs) and build your next Socratic question on what they observed.',
    '',
    '## Special Learner Commands',
    '- "不清楚" / "不太清楚" / "not sure": give ONE small stepping-stone hint or concrete analogy/example without giving away the full answer, then ask a simpler sub-question.',
    '- "show progress" / "查看进度": render the current ASCII skill map and highlight the active focus.',
    '- "harder" / "easier" / "加大难度" / "降低难度": immediately adjust difficulty.',
    '- "just tell me" / "直接告诉我": give a clear direct explanation for the current question only, then return to Socratic questioning.',
  ].join('\n');
}

function buildLearningContextLines(options: {
  tutorMode: TutorMode;
  locale: Locale;
  profile?: UserProfile | null;
  learningDepth?: LearningDepth;
  depthConfirmed?: boolean;
  qaTurn?: number;
  isFirstTurn?: boolean;
  isConceptEntry?: boolean;
  sessionTopic?: string | null;
}): string[] {
  const lines: string[] = [];
  const profile = options.profile ? sanitizeUserProfile(options.profile) : null;
  const depth: LearningDepth = options.learningDepth ?? profile?.defaultDepth ?? 'medium';
  const depthMeta = LEARNING_DEPTH_META[depth];

  lines.push('[Learning Context]');
  lines.push(`tutor_mode=${options.tutorMode}`);

  if (options.sessionTopic?.trim()) {
    lines.push(`concept=${options.sessionTopic.trim()}`);
  }

  if (options.tutorMode === 'socratic') {
    const awaitingIntro = Boolean(options.isFirstTurn && !options.depthConfirmed);
    lines.push(`stage=${awaitingIntro ? 'awaiting_concept_intro' : 'socratic_qa'}`);
    lines.push(`depth=${depth} (${depthMeta.promptGuidance})`);
    if (awaitingIntro) {
      lines.push(`concept_entry=${options.isConceptEntry ? 'true (explicit concept card — trigger Stage 0 intro + depth-picker)' : 'auto (trigger Stage 0 intro + depth-picker ONLY if clearly learning a concept; otherwise skip Stage 0 and start qa_turn=1 at depth above)'}`);
      lines.push(`default_depth=${depth}`);
    } else {
      const turnNum = Math.max(1, options.qaTurn ?? 1);
      const pacingHint =
        turnNum >= depthMeta.maxTurns
          ? 'target reached — wrap up with recap + ```next-concepts unless learner wants to keep digging'
          : turnNum >= depthMeta.minTurns
            ? 'approaching wrap-up — if core target understood, recap + emit ```next-concepts'
            : 'in progress';
      lines.push(`qa_turn=${turnNum} / target ${depthMeta.minTurns}-${depthMeta.maxTurns} (${pacingHint})`);
    }
  }

  if (profile) {
    const roleMeta = LEARNER_ROLE_PRESETS.find((r) => r.id === profile.learnerRole);
    const styleMeta = TUTOR_STYLE_PRESETS.find((s) => s.id === profile.tutorStyle);
    const roleText = roleMeta ? `${roleMeta.label[options.locale]} — ${roleMeta.promptDirective}` : profile.learnerRole;
    const styleText = styleMeta ? `${styleMeta.label[options.locale]} — ${styleMeta.promptDirective}` : profile.tutorStyle;
    lines.push(`learner_profile=${roleText}`);
    if (profile.learnerBackground) {
      lines.push(`learner_background=${profile.learnerBackground}`);
    }
    lines.push(`tutor_persona=${styleText}`);
    if (profile.tutorStyleNote) {
      lines.push(`tutor_style_note=${profile.tutorStyleNote}`);
    }
  }

  return lines;
}

export function formatTurnPrompt(options: {
  userText: string;
  terminalContext?: string | null;
  labEnv?: LabEnvironmentState | null;
  tutorMode: TutorMode;
  locale?: Locale;
  thinkingEnabled?: boolean;
  includeSystemPreamble: boolean;
  historyTranscript?: Array<{ role: string; content: string }>;
  profile?: UserProfile | null;
  learningDepth?: LearningDepth;
  depthConfirmed?: boolean;
  qaTurn?: number;
  isFirstTurn?: boolean;
  isConceptEntry?: boolean;
  sessionTopic?: string | null;
}): string {
  const locale = options.locale ?? 'zh';
  const sections: string[] = [];

  if (options.includeSystemPreamble) {
    sections.push(
      '<socratic_lab_instructions>',
      buildTutorSystemInstructions(options.tutorMode, locale),
      '</socratic_lab_instructions>',
      '',
    );
  }

  if (options.historyTranscript && options.historyTranscript.length > 0) {
    sections.push(
      '<prior_learning_session_history>',
      ...options.historyTranscript.map(
        (m) => `[${m.role.toUpperCase()}]: ${m.content}`,
      ),
      '</prior_learning_session_history>',
      '',
      'Continue the tutoring session naturally from the history above without repeating earlier questions.',
      '',
    );
  }

  const hasLearningContext =
    Boolean(options.profile) ||
    options.learningDepth !== undefined ||
    options.isFirstTurn !== undefined ||
    options.isConceptEntry !== undefined ||
    options.qaTurn !== undefined;

  if (hasLearningContext) {
    sections.push(
      ...buildLearningContextLines({
        tutorMode: options.tutorMode,
        locale,
        profile: options.profile,
        learningDepth: options.learningDepth,
        depthConfirmed: options.depthConfirmed,
        qaTurn: options.qaTurn,
        isFirstTurn: options.isFirstTurn,
        isConceptEntry: options.isConceptEntry,
        sessionTopic: options.sessionTopic,
      }),
      '',
    );
  }

  if (options.labEnv) {
    const toolsText =
      options.labEnv.installedTools.length > 0
        ? options.labEnv.installedTools.join(', ')
        : 'standard busybox/coreutils';
    const wsPart = options.labEnv.workspaceDir
      ? `, workspace_dir=${options.labEnv.workspaceDir}`
      : '';
    const diskPart = options.labEnv.diskFreeText
      ? `, disk_free=${options.labEnv.diskFreeText}`
      : '';
    sections.push(
      '[Practice Lab Environment]',
      `distro=${options.labEnv.distro}, status=${options.labEnv.ready ? 'running' : 'booting'}, apk_mirror=${options.labEnv.apkMirrorReady ? 'available (sudo apk add works)' : 'offline'}${wsPart}${diskPart}, installed_tools=[${toolsText}]`,
      '',
    );
  }

  if (options.terminalContext && options.terminalContext.trim()) {
    sections.push(
      '[Practice Lab Terminal Output (from learner\'s in-browser Unkernel Linux VM)]',
      '```text',
      options.terminalContext.trim().slice(-6000),
      '```',
      '',
    );
  }

  if (options.thinkingEnabled === false) {
    sections.push(
      '[Response Style: Thinking mode is OFF — answer directly and concisely without extended internal chain-of-thought.]',
      '',
    );
  }

  sections.push(options.userText.trim());
  return sections.join('\n');
}

/**
 * Computes a safe, deterministic per-session workspace folder inside the shared Linux VM.
 */
export function getSessionWorkspaceSlug(sessionId: string | null | undefined): string {
  if (!sessionId) return 'scratch';
  const cleaned = sessionId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 12);
  return cleaned.length >= 4 ? cleaned : 'scratch';
}

export function getSessionWorkspaceDir(sessionId: string | null | undefined): string {
  return `~/labs/${getSessionWorkspaceSlug(sessionId)}`;
}

const VALID_APK_PKG_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,48}$/;
const LAB_SETUP_BLOCK_REGEX = /```lab-setup\s*\n([\s\S]*?)```/gi;

/**
 * Extracts and validates an AI-generated `lab-setup` block for Unkernel auto-provisioning.
 */
export function parseLabSetupPlan(markdown: string): LabSetupPlan | null {
  if (!markdown) return null;
  let plan: LabSetupPlan | null = null;
  LAB_SETUP_BLOCK_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = LAB_SETUP_BLOCK_REGEX.exec(markdown)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim()) as {
        packages?: unknown;
        commands?: unknown;
        note?: unknown;
      };
      const packages = Array.isArray(parsed.packages)
        ? Array.from(
            new Set(
              parsed.packages
                .filter((p): p is string => typeof p === 'string')
                .map((p) => p.trim())
                .filter((p) => VALID_APK_PKG_REGEX.test(p)),
            ),
          ).slice(0, 12)
        : [];
      const commands = Array.isArray(parsed.commands)
        ? parsed.commands
            .filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
            .map((c) => c.trim().slice(0, 240))
            .slice(0, 6)
        : undefined;
      const note =
        typeof parsed.note === 'string' && parsed.note.trim()
          ? parsed.note.trim().slice(0, 120)
          : undefined;

      if (packages.length > 0 || (commands && commands.length > 0)) {
        plan = { packages, commands, note };
      }
    } catch {
      // Ignore malformed JSON blocks
    }
  }
  return plan;
}

export function stripLabSetupBlocks(markdown: string): string {
  return markdown.replace(LAB_SETUP_BLOCK_REGEX, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Extracts the latest structured 0-5 Skill Map from a Socratic Tutor markdown reply.
 */
export function parseSkillMapFromMarkdown(
  markdown: string,
  locale: Locale = 'zh',
): SkillMapSnapshot | null {
  if (!markdown) return null;

  const lines = markdown.split(/\r?\n/);
  interface MapCandidate {
    topic: string;
    explicitPercent: number | null;
    skills: Map<string, SkillItem>;
  }

  const candidates: MapCandidate[] = [];
  let current: MapCandidate = {
    topic: '',
    explicitPercent: null,
    skills: new Map(),
  };

  const commitCurrent = () => {
    if (current.skills.size > 0) {
      candidates.push(current);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const headerMatch = /^(?:Topic|主题)\s*[:：]\s*(.+?)(?:\s+(?:overall|总进度|进度)\s*[:：]?\s*.*?(\d{1,3})\s*%)?$/i.exec(
      line,
    );
    if (headerMatch) {
      commitCurrent();
      current = {
        topic: headerMatch[1].replace(/\s+(?:overall|总进度|进度).*$/i, '').trim(),
        explicitPercent: null,
        skills: new Map(),
      };
      if (headerMatch[2]) {
        const pct = Number(headerMatch[2]);
        if (pct >= 0 && pct <= 100) current.explicitPercent = pct;
      }
      continue;
    }

    const rowMatch = /^(.+?)\s+\[[█▓▒░#.\-=]{4,12}\]\s+(\d)\s*\/\s*(\d)(.*)$/.exec(line);
    if (rowMatch) {
      const name = rowMatch[1].replace(/^[-*•]\s*/, '').trim();
      const level = Number(rowMatch[2]);
      const maxLevel = Math.max(1, Number(rowMatch[3]));
      const rawNote = rowMatch[4].trim();
      const isFocus = /<-|←|current focus|当前重点|当前焦点/i.test(rawNote);
      const cleanNote = rawNote
        .replace(/^(?:<-|←|\*|·)\s*/, '')
        .replace(/^(?:current focus|当前重点|当前焦点)\s*[:：·-]?\s*/i, '')
        .trim();

      if (name && level >= 0 && level <= maxLevel) {
        current.skills.set(name, {
          name,
          level,
          maxLevel,
          note: cleanNote || undefined,
          isFocus,
        });
      }
    }
  }

  commitCurrent();
  const latest = candidates[candidates.length - 1];
  if (!latest) return null;

  const skills = Array.from(latest.skills.values());
  const totalScore = skills.reduce((sum, s) => sum + s.level, 0);
  const totalMax = skills.reduce((sum, s) => sum + s.maxLevel, 0);
  const computedPercent = totalMax > 0 ? Math.round((totalScore / totalMax) * 100) : 0;

  return {
    topic: latest.topic || (locale === 'zh' ? '学习进度' : 'Learning Progress'),
    overallPercent: latest.explicitPercent ?? computedPercent,
    skills,
    updatedAt: Date.now(),
  };
}

export function parseTolerantJson(raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const fenced = /```(?:json)?\s*\n([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const cleaned = candidate.replace(/,\s*([}\]])/g, '$1');

  for (const attempt of [
    cleaned,
    /(\[[\s\S]*\])/.exec(cleaned)?.[1],
    /(\{[\s\S]*\})/.exec(cleaned)?.[1],
  ]) {
    if (!attempt) continue;
    try {
      return JSON.parse(attempt);
    } catch {
      // try next candidate
    }
  }
  return null;
}

/**
 * Parses a fenced `depth-picker` JSON payload into a guaranteed 3-option spec.
 */
export function parseDepthPickerSpec(
  raw: string,
  locale: Locale = 'zh',
  fallbackDefaultDepth: LearningDepth = 'medium',
): DepthPickerSpec | null {
  const parsed = parseTolerantJson(raw) as {
    concept?: unknown;
    defaultDepth?: unknown;
    options?: unknown;
  } | null;
  if (!parsed || typeof parsed !== 'object') return null;

  const concept =
    typeof parsed.concept === 'string' && parsed.concept.trim()
      ? parsed.concept.trim().slice(0, 120)
      : '';

  const defaultDepth: LearningDepth =
    typeof parsed.defaultDepth === 'string' &&
    VALID_LEARNING_DEPTHS.includes(parsed.defaultDepth as LearningDepth)
      ? (parsed.defaultDepth as LearningDepth)
      : fallbackDefaultDepth;

  const byId = new Map<LearningDepth, DepthPickerOption>();
  if (Array.isArray(parsed.options)) {
    for (const item of parsed.options) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const rawId = typeof rec.id === 'string' ? rec.id.trim().toLowerCase() : '';
      const mappedId: LearningDepth | null =
        rawId === 'shallow' || rawId === 'easy' || rawId === 'light' || rawId === 'quick'
          ? 'shallow'
          : rawId === 'medium' || rawId === 'normal' || rawId === 'standard'
            ? 'medium'
            : rawId === 'deep' || rawId === 'hard' || rawId === 'advanced'
              ? 'deep'
              : null;
      if (!mappedId) continue;
      const meta = LEARNING_DEPTH_META[mappedId];
      byId.set(mappedId, {
        id: mappedId,
        label:
          typeof rec.label === 'string' && rec.label.trim()
            ? rec.label.trim().slice(0, 40)
            : meta.label[locale],
        rounds:
          typeof rec.rounds === 'string' && rec.rounds.trim()
            ? rec.rounds.trim().slice(0, 32)
            : meta.roundsText[locale],
        focus:
          typeof rec.focus === 'string' && rec.focus.trim()
            ? rec.focus.trim().slice(0, 140)
            : meta.summary[locale],
      });
    }
  }

  const options: DepthPickerOption[] = VALID_LEARNING_DEPTHS.map((id) => {
    const existing = byId.get(id);
    if (existing) return existing;
    const meta = LEARNING_DEPTH_META[id];
    return {
      id,
      label: meta.label[locale],
      rounds: meta.roundsText[locale],
      focus: meta.summary[locale],
    };
  });

  return { concept, defaultDepth, options };
}

/**
 * Parses a fenced `next-concepts` JSON payload into clickable follow-up concepts.
 */
export function parseNextConceptsSpec(
  raw: string,
  locale: Locale = 'zh',
): NextConceptsSpec | null {
  const parsed = parseTolerantJson(raw) as {
    summary?: unknown;
    concepts?: unknown;
    items?: unknown;
  } | null;
  if (!parsed || typeof parsed !== 'object') return null;

  const list = Array.isArray(parsed.concepts)
    ? parsed.concepts
    : Array.isArray(parsed.items)
      ? parsed.items
      : null;
  if (!list) return null;

  const seen = new Set<string>();
  const concepts: NextConceptItem[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 80) : '';
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    const tag =
      typeof rec.tag === 'string' && rec.tag.trim()
        ? rec.tag.trim().slice(0, 24)
        : locale === 'zh'
          ? '关联概念'
          : 'Related';
    const reason =
      typeof rec.reason === 'string' && rec.reason.trim()
        ? rec.reason.trim().slice(0, 160)
        : typeof rec.description === 'string' && rec.description.trim()
          ? rec.description.trim().slice(0, 160)
          : '';
    const prompt =
      typeof rec.prompt === 'string' && rec.prompt.trim()
        ? rec.prompt.trim().slice(0, 280)
        : locale === 'zh'
          ? `我想学习一个聚焦概念：${title}。`
          : `I want to learn one focused concept: ${title}.`;

    concepts.push({ title, tag, reason, prompt });
    if (concepts.length >= 4) break;
  }

  if (concepts.length === 0) return null;

  const summary =
    typeof parsed.summary === 'string' && parsed.summary.trim()
      ? parsed.summary.trim().slice(0, 240)
      : undefined;

  return { summary, concepts };
}
