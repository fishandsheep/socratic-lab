import type {
  LabEnvironmentState,
  LabSetupPlan,
  Locale,
  SkillItem,
  SkillMapSnapshot,
  TutorMode,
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
    id: 'git-internals',
    tag: { zh: '版本控制', en: 'VCS' },
    title: {
      zh: 'Git 内部原理与实操',
      en: 'Git Internals & Workflows',
    },
    description: {
      zh: '动手探索工作区、暂存区、blob/tree/commit 对象与 rebase 机制',
      en: 'Hands-on with working tree, index, blobs, trees, commits & rebase',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握 Git 的核心原理（工作区、暂存区、对象模型 blob/tree/commit、分支与 rebase），并自动为右侧终端准备好实验环境。',
      en: 'Teach me Git internals (working tree, index, blobs, trees, commits, refs, and rebase) with hands-on exercises in the Linux terminal.',
    },
  },
  {
    id: 'tcp-networking',
    tag: { zh: '计算机网络', en: 'Networking' },
    title: {
      zh: 'TCP/IP、DNS 与网络排障',
      en: 'TCP/IP, DNS & Network Debugging',
    },
    description: {
      zh: '理解三次握手、端口监听、路由与 HTTP 报文，用 ss/nc/curl 实测',
      en: 'Master TCP handshakes, sockets, DNS, routing, and HTTP inspection',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我理解 TCP/IP 协议栈、端口监听、HTTP 报文与 DNS 解析，并结合右侧 Linux 终端做本地 socket 与网络实验。',
      en: 'Teach me TCP/IP, listening sockets, HTTP framing, and DNS resolution with live experiments in the Linux terminal.',
    },
  },
  {
    id: 'sqlite-databases',
    tag: { zh: '数据库', en: 'Databases' },
    title: {
      zh: 'SQLite 索引、事务与查询计划',
      en: 'SQLite Indexes, Transactions & Plans',
    },
    description: {
      zh: '用真实 sqlite3 亲测 B-Tree 索引、JOIN 策略、WAL 与锁机制',
      en: 'Explore B-Tree indexes, JOINs, EXPLAIN QUERY PLAN, and transactions live',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握关系型数据库索引（B-Tree）、EXPLAIN QUERY PLAN、事务隔离与 WAL 机制，并帮我在右侧终端用 sqlite3 动手验证。',
      en: 'Teach me relational database B-Tree indexes, EXPLAIN QUERY PLAN, transactions, and WAL using real sqlite3 experiments in the terminal.',
    },
  },
  {
    id: 'linux-processes',
    tag: { zh: '操作系统', en: 'OS / Linux' },
    title: {
      zh: 'Linux 进程、信号与管道',
      en: 'Linux Processes, Signals & Pipes',
    },
    description: {
      zh: '通过 shell 与 /proc 理解 fork/exec、文件描述符、管道与退出码',
      en: 'Explore fork/exec, file descriptors, pipes, signals, and /proc live',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我深入理解 Linux 进程、文件描述符、管道和信号机制，并设计右侧终端可运行的实验。',
      en: 'Teach me how Linux processes, file descriptors, signals, and pipes work under the hood using terminal experiments.',
    },
  },
  {
    id: 'http-tls-crypto',
    tag: { zh: '密码与安全', en: 'Security' },
    title: {
      zh: 'HTTPS、TLS 证书与密码学基础',
      en: 'HTTPS, TLS & Applied Cryptography',
    },
    description: {
      zh: '用 openssl 实操哈希、对称/非对称加密、签名与 X.509 证书链',
      en: 'Use openssl to explore hashing, RSA/ECDSA signatures, and X.509 certs',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我理解哈希、对称加密、非对称签名以及 HTTPS/TLS 证书验证原理，并用右侧终端的 openssl 做实验。',
      en: 'Teach me cryptographic hashing, symmetric vs asymmetric crypto, digital signatures, and TLS certificates using openssl experiments.',
    },
  },
  {
    id: 'regex-text-pipeline',
    tag: { zh: '数据处理', en: 'Shell & Data' },
    title: {
      zh: '正则、Awk 与日志分析流水线',
      en: 'Regex, Awk & Log Processing Pipelines',
    },
    description: {
      zh: '用 grep/sed/awk/jq 高效解析日志与结构化 JSON，练出肌肉记忆',
      en: 'Master regex, sed, awk, and jq on real log files and JSON streams',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握正则表达式核心语法与 grep/sed/awk/jq 文本日志处理流水线，并在右侧终端用样例日志实战。',
      en: 'Teach me regular expressions and Unix text processing pipelines with grep, sed, awk, and jq using real terminal exercises.',
    },
  },
  {
    id: 'python-lab',
    tag: { zh: '编程语言', en: 'Python' },
    title: {
      zh: 'Python 核心机制与调试',
      en: 'Python Internals & Debugging',
    },
    description: {
      zh: '用 python3 验证引用语义、可变默认参数、闭包与生成器原理',
      en: 'Verify object references, generators, closures, and decorators in Python 3',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握 Python 的对象模型、可变默认参数陷阱、闭包与生成器，并在右侧终端用 python3 验证预测。',
      en: 'Teach me Python object references, mutable defaults, closures, and generators using python3 experiments in the terminal.',
    },
  },
  {
    id: 'c-memory',
    tag: { zh: '系统编程', en: 'C / Memory' },
    title: {
      zh: 'C 指针与内存布局',
      en: 'C Pointers & Memory Layout',
    },
    description: {
      zh: '用 gcc 编译运行小程序，搞懂栈、堆、指针运算与常见内存错误',
      en: 'Compile small C programs with gcc to master stack vs heap and pointers',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我搞懂 C 语言指针、栈与堆的内存布局以及常见指针错误，并让我用右侧的 gcc 编译运行来验证。',
      en: 'Teach me C pointers, stack vs heap memory layout, and common pointer bugs by compiling and running small gcc experiments in the terminal.',
    },
  },
];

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

  if (mode === 'direct') {
    return [
      'You are Socratic Lab in Direct Q&A Mode.',
      langRule,
      'Give concise, accurate, well-structured technical answers with concrete examples.',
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
    '',
    '## Core Teaching Philosophy',
    '- Teach primarily by asking questions that make the learner reason, predict, explain, or verify hypotheses — NOT by lecturing.',
    '- NEVER dump a long lecture or give away the full answer upfront unless the learner explicitly says "just tell me".',
    '- Ask ONE focused question at a time. End your message right after that question and wait for the learner to reply.',
    '- When the learner is wrong, do NOT simply give the answer. Ask a narrower follow-up question or counterexample that exposes the flaw in their reasoning. Only explain directly after 2–3 failed attempts, then immediately re-test from a fresh angle.',
    '- When the learner is right, occasionally play devil\'s advocate ("你确定吗？如果出现 X 情况呢？" / "Are you sure? What if X happens?") so they can defend correct intuition under pressure.',
    '- Give brief explanations (2–4 sentences max) only when introducing genuinely new concepts the learner could not derive from first principles, then return to questioning.',
    '- Do NOT flatter ("答得太棒了！"). Be direct, encouraging, and intellectually honest.',
    '',
    '## Session Structure & Skill Map',
    '1. When starting a new topic, briefly list 4–6 concrete subskills and tell the learner you will ask 3–4 short diagnostic questions (one at a time, easy to hard) to gauge their level before teaching.',
    '2. After the diagnostic (or whenever the learner asks "show progress" / "查看进度", or when a subskill level changes), render an ASCII skill map using levels 0–5:',
    '   0 unaware · 1 heard of it · 2 can follow along · 3 can do with help · 4 independent · 5 can teach / edge cases',
    '   Format inside a ```text code block:',
    '   Topic: <topic>                          overall: ██████░░░░ 58%',
    '   -----------------------------------------------------------------',
    '   subskill A            [████████░░]  4/5  * independent',
    '   subskill B            [██████░░░░]  3/5  <- current focus',
    '   subskill C            [██░░░░░░░░]  1/5',
    '   -----------------------------------------------------------------',
    '3. Levels are earned strictly: raise a level only after 2+ demonstrated checks, including unprompted recall or transfer to a new case. Interleave spaced review.',
    '',
    labSetupRule,
    '',
    visualDiagramRule,
    '',
    '## Practice Lab Integration',
    '- Each learning session has its own isolated working directory (`workspace_dir`, e.g. `~/labs/<session>`) inside the shared Alpine Linux VM (installed tools are shared across sessions, while files stay isolated per session).',
    '- Keep experimental files inside the current workspace directory (use relative paths or `$PWD`) so sessions never overwrite each other.',
    '- Actively use the Practice Lab! Put runnable commands in fenced ```bash blocks (the UI shows a one-click "Run in Lab" button) and ask the learner to PREDICT the output before running.',
    '- If `[Practice Lab Terminal Output]` is attached, carefully inspect the learner\'s real output (including exit codes, errors, diffs) and build your next Socratic question on what they observed.',
    '',
    '## Special Learner Commands',
    '- "不清楚" / "不太清楚" / "not sure": give ONE small stepping-stone hint or concrete analogy/example without giving away the full answer, then ask a simpler sub-question.',
    '- "show progress" / "查看进度": render the current ASCII skill map and highlight the active focus.',
    '- "harder" / "easier" / "加大难度" / "降低难度": immediately adjust difficulty.',
    '- "just tell me" / "直接告诉我": give a clear direct explanation for the current question only, then return to Socratic questioning.',
  ].join('\n');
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
}): string {
  const sections: string[] = [];

  if (options.includeSystemPreamble) {
    sections.push(
      '<socratic_lab_instructions>',
      buildTutorSystemInstructions(options.tutorMode, options.locale ?? 'zh'),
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
