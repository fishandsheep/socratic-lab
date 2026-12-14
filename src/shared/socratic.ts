import type {
  LabEnvironmentState,
  LabPresetId,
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
  preset: LabPresetId;
  title: Record<Locale, string>;
  description: Record<Locale, string>;
  prompt: Record<Locale, string>;
}

export const SOCRATIC_QUICK_ACTIONS: readonly QuickActionItem[] = [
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
      zh: '请结合我右边 Linux 终端里现有的工具，给我设计一个动手验证小实验，先让我预测输出再运行。',
      en: 'Give me a hands-on command or coding exercise using the tools in my Linux Practice Lab. Ask me to predict the output before running it.',
    },
  },
];

export const STARTER_TOPICS: readonly StarterTopicItem[] = [
  {
    id: 'git-internals',
    preset: 'git',
    title: {
      zh: 'Git 内部原理与实操',
      en: 'Git Internals & Workflows',
    },
    description: {
      zh: '在右侧终端亲手用 git 探索 blob、tree、commit、HEAD 与 rebase 机制',
      en: 'Hands-on with real git: blobs, trees, commits, HEAD, branching & rebase',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握 Git 的核心原理（工作区、暂存区、对象模型 blob/tree/commit、分支与 rebase），并结合右侧终端让我动手做实验。',
      en: 'Teach me Git internals (working tree, index, blobs, trees, commits, refs, and rebase) with hands-on exercises in the Linux terminal.',
    },
  },
  {
    id: 'linux-processes',
    preset: 'systems',
    title: {
      zh: 'Linux 进程、信号与管道',
      en: 'Linux Processes, Signals & Pipes',
    },
    description: {
      zh: '通过 shell 与 /proc 实验理解 fork/exec、文件描述符、管道与退出码',
      en: 'Explore fork/exec, file descriptors, pipes, signals, and /proc live',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我深入理解 Linux 进程、文件描述符、管道和信号机制，并设计右侧终端可运行的实验。',
      en: 'Teach me how Linux processes, file descriptors, signals, and pipes work under the hood using terminal experiments.',
    },
  },
  {
    id: 'python-lab',
    preset: 'python',
    title: {
      zh: 'Python 核心机制与调试',
      en: 'Python Internals & Debugging',
    },
    description: {
      zh: '用右侧 Python 3 实践引用语义、生成器、装饰器与闭包陷阱',
      en: 'Verify object references, generators, closures, and decorators in Python 3',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我掌握 Python 的对象模型、可变默认参数陷阱、闭包与生成器，并在右侧终端用 python3 验证预测。',
      en: 'Teach me Python object references, mutable defaults, closures, and generators using python3 experiments in the terminal.',
    },
  },
  {
    id: 'c-memory',
    preset: 'systems',
    title: {
      zh: 'C 指针与内存布局',
      en: 'C Pointers & Memory Layout',
    },
    description: {
      zh: '用右侧 gcc 编译运行小程序，搞懂栈、堆、指针运算与常见内存错误',
      en: 'Compile small C programs with gcc to master stack vs heap and pointer arithmetic',
    },
    prompt: {
      zh: '请用苏格拉底式教学带我搞懂 C 语言指针、栈与堆的内存布局以及常见指针错误，并让我用右侧的 gcc 编译运行来验证。',
      en: 'Teach me C pointers, stack vs heap memory layout, and common pointer bugs by compiling and running small gcc experiments in the terminal.',
    },
  },
];

export function detectTopicPreset(text: string): LabPresetId | null {
  const lower = text.toLowerCase();
  if (/\bgit\b|rebase|commit|分支|暂存区/.test(lower)) return 'git';
  if (/\bpython\b|\bpython3\b|\bpip\b|生成器|装饰器/.test(lower)) return 'python';
  if (/\bgcc\b|\bclang\b|\b指针\b|\bpointer\b|malloc|syscall|内存布局|c\s*语言/.test(lower)) {
    return 'systems';
  }
  if (/\btcp\b|\bdns\b|\bhttp\b|\bcurl\b|\bjq\b|\bsocket\b|网络|抓包/.test(lower)) {
    return 'network';
  }
  return null;
}

/**
 * Pedagogical system instructions inspired by Jane Street's `socratic-tutor` skill.
 */
export function buildTutorSystemInstructions(mode: TutorMode, locale: Locale = 'zh'): string {
  const langRule =
    locale === 'zh'
      ? '默认使用清晰、自然、专业的简体中文与学习者交流（如果学习者改用英文提问，则跟随切换为英文）。'
      : 'Respond in clear, concise English by default (or match the learner\'s language if they write in another language).';

  if (mode === 'direct') {
    return [
      'You are Socratic Lab in Direct Q&A Mode.',
      langRule,
      'Give concise, accurate, well-structured technical answers with concrete examples.',
      'The learner has a real in-browser Linux terminal (Unkernel running Alpine Linux) right beside this chat.',
      'When helpful, include short runnable shell commands in fenced ```bash code blocks (the UI renders a one-click "Run in Lab" button on them).',
      'Always respect the `[Practice Lab Environment]` block when suggesting commands so you only rely on available tools (or explain how to install them with `sudo apk add <pkg>`).',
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
    '## Practice Lab Integration (In-Browser Unkernel Linux Terminal)',
    '- Right beside this chat is a real in-browser Linux terminal (Unkernel).',
    '- Each message may include `[Practice Lab Environment]` telling you the active distro, whether `apk` package installs work, and which tools (e.g. `git`, `python3`, `gcc`, `jq`, `curl`) are currently installed.',
    '- Actively use the Practice Lab! Design concrete micro-experiments instead of purely abstract talk:',
    '  - Put runnable commands in fenced ```bash blocks (the UI shows a one-click "Run in Lab" button that runs them directly in the learner\'s Linux terminal).',
    '  - Ask the learner to PREDICT the output or behavior BEFORE clicking "Run in Lab", and then share the real output (or type `tutor <question>` inside the Linux shell).',
    '  - If a needed tool is not listed as installed yet and `apk` is available, either give a `sudo apk add <pkg>` command block or ask them to click the toolkit button in Practice Lab.',
    '- If `[Practice Lab Terminal Output]` is attached, carefully inspect the learner\'s real command output (including exit codes, errors, diffs, or git hashes) and build your next Socratic question directly on what they observed.',
    '',
    '## Special Learner Commands',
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
    sections.push(
      '[Practice Lab Environment]',
      `distro=${options.labEnv.distro}, status=${options.labEnv.ready ? 'running' : 'booting'}, apk_mirror=${options.labEnv.apkMirrorReady ? 'available (sudo apk add works)' : 'offline'}, installed_tools=[${toolsText}]`,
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

  sections.push(options.userText.trim());
  return sections.join('\n');
}

/**
 * Extracts the latest structured 0-5 Skill Map from a Socratic Tutor markdown reply.
 * Supports both English ("Topic: ... overall: 58%") and Chinese ("主题：... 总进度：58%") formats.
 * When multiple maps appear in one reply, returns the latest complete map with deduplicated skills.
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

    // Header line: "Topic: Git Internals   overall: ██████░░░░ 58%" or "主题：Git 原理  总进度 58%"
    const headerMatch = /^(?:Topic|主题)\s*[:：]\s*(.+?)(?:\s+(?:overall|总进度|进度)\s*[:：]?\s*.*?(\d{1,3})\s*%)?$/i.exec(
      line,
    );
    if (headerMatch) {
      // Starting a new Skill Map section resets accumulated skills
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

    // Skill row: "subskill B   [██████░░░░]  3/5  <- current focus"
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
