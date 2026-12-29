import type { TutorId } from './types.js';
import { buildTutorSystemInstructions } from './tutors/common.js';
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
  'career_switch',
  'engineer',
];

export const VALID_TUTOR_STYLES: readonly TutorStylePreset[] = [
  'concise',
  'vivid',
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
    id: 'career_switch',
    label: { zh: '自学 / 转行新手', en: 'Self-Taught / Career Switcher' },
    hint: { zh: '从基础讲起，结合实际案例', en: 'Start with basics and examples' },
    promptDirective:
      'The learner is a self-taught beginner / career switcher. Avoid assuming unspoken CS prerequisites, explain why each concept matters in real projects, and keep mental models practical.',
  },
  {
    id: 'engineer',
    label: { zh: '经验丰富的工程师', en: 'Experienced Engineer' },
    hint: { zh: '直切原理、权衡与实践', en: 'Focus on internals and tradeoffs' },
    promptDirective:
      'The learner is an experienced software engineer. Skip elementary definitions, focus on mechanisms, invariants, performance/security tradeoffs, edge cases, and production debugging intuition.',
  },
];

export const TUTOR_STYLE_PRESETS: readonly TutorStyleMeta[] = [
  {
    id: 'concise',
    label: { zh: '干练简洁', en: 'Crisp & Concise' },
    hint: { zh: '直击重点，减少铺垫', en: 'Direct, high-signal, zero fluff' },
    promptDirective:
      'Tone & style: Crisp, punchy, zero fluff. Keep every reply tight, structured, and high-signal without filler pleasantries.',
  },
  {
    id: 'vivid',
    label: { zh: '丰富生动', en: 'Vivid & Illustrative' },
    hint: { zh: '善用比喻和场景举例', en: 'Rich analogies, concrete scenes & storytelling' },
    promptDirective:
      'Tone & style: Vivid, engaging, and illustrative. Use memorable concrete analogies, mini-scenarios, and mental imagery while still keeping turns focused.',
  },
];

export function createDefaultUserProfile(): UserProfile {
  return {
    learnerRole: 'career_switch',
    learnerBackground: '',
    tutorStyle: 'concise',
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
    return `我选择「${meta.label.zh}」（约 ${meta.roundsText.zh}），请开始学习。`;
  }
  return `I choose "${meta.label.en}" (~${meta.roundsText.en}). Please begin the lesson.`;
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
    recommendedTutor: ['tcp-handshake', 'btree-index', 'linux-pipes-fds'].includes(topic.id) ? 'socrates' : 'feynman',
    tag: topic.tag[locale],
    title: topic.title[locale],
    description: topic.description[locale],
    prompt: topic.prompt[locale],
  }));
}

/**
 * Pedagogical system instructions inspired by Jane Street's `socratic-tutor` skill.
 */
export { buildTutorSystemInstructions };

function buildLearningContextLines(options: {
  selection?: TutorId;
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
  lines.push(`tutor_mode=${options.selection === 'socrates' ? 'socratic' : options.selection ?? options.tutorMode}`);

  if (options.sessionTopic?.trim()) {
    lines.push(`concept=${options.sessionTopic.trim()}`);
  }

  if (options.tutorMode === 'socratic') {
    const awaitingIntro = Boolean(options.isFirstTurn && !options.depthConfirmed);
    lines.push(`stage=${awaitingIntro ? 'awaiting_concept_intro' : options.selection === 'feynman' ? 'teach_back' : 'socratic_qa'}`);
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

    lines.push(`tutor_persona=${styleText}`);

  }

  return lines;
}

export function formatTurnPrompt(options: {
  userText: string;
  terminalContext?: string | null;
  labEnv?: LabEnvironmentState | null;
  selection?: TutorId;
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
      buildTutorSystemInstructions(options.tutorMode, locale, options.selection, options.depthConfirmed),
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
        selection: options.selection,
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

const SKILL_HEADER_REGEX =
  /^(?:Topic|主题)\s*[:：]\s*(.+?)(?:\s+(?:overall|总进度|进度)\s*[:：]?\s*.*?(\d{1,3})\s*%)?$/i;
const SKILL_ROW_REGEX =
  /^(.+?)\s+(?:\[([█▓▒░■□●○━─#.\-=]{4,14})\]|([█▓▒░■□●○━─]{4,14}))\s+(\d+)\s*\/\s*(\d+)(.*)$/;
const SKILL_DIVIDER_REGEX = /^[-─═_=*·\s]{3,}$/;
const SKILL_LEGEND_REGEX = /^0\s+\S+.*1\s+\S+/;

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

    const headerMatch = SKILL_HEADER_REGEX.exec(line);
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

    const rowMatch = SKILL_ROW_REGEX.exec(line);
    if (rowMatch) {
      const name = rowMatch[1].replace(/^[-*•]\s*/, '').trim();
      const level = Number(rowMatch[4]);
      const maxLevel = Math.max(1, Number(rowMatch[5]));
      const rawNote = rowMatch[6].trim();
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

/**
 * Recognizes whether a fenced `text`/plain code block represents an ASCII skill progress map
 * and returns its structured snapshot for native aligned card rendering.
 */
export function parseSkillMapCodeBlock(
  rawCode: string,
  locale: Locale = 'zh',
): SkillMapSnapshot | null {
  if (!rawCode || !rawCode.trim()) return null;

  const snapshot = parseSkillMapFromMarkdown(rawCode, locale);
  if (!snapshot || snapshot.skills.length === 0) return null;

  const lines = rawCode
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !SKILL_DIVIDER_REGEX.test(l));

  if (lines.length === 0) return null;

  let recognized = 0;
  let hasHeader = false;
  for (const line of lines) {
    if (SKILL_HEADER_REGEX.test(line)) {
      hasHeader = true;
      recognized += 1;
    } else if (SKILL_ROW_REGEX.test(line) || SKILL_LEGEND_REGEX.test(line)) {
      recognized += 1;
    }
  }

  const ratio = recognized / lines.length;
  if (ratio < 0.6) return null;
  if (!hasHeader && snapshot.skills.length < 2) return null;

  return snapshot;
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
