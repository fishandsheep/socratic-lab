import type { LabPresetId, Locale } from '../shared/types.js';

const STORAGE_KEY = 'socratic-lab-locale';

export function getInitialLocale(): Locale {
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  }
  return 'zh';
}

export function saveLocale(locale: Locale): void {
  if (typeof window !== 'undefined') {
    window.localStorage.setItem(STORAGE_KEY, locale);
  }
}

export interface LabPresetDefinition {
  id: LabPresetId;
  packages: string[];
  probeBin: string;
  label: Record<Locale, string>;
  description: Record<Locale, string>;
  initScript?: string;
}

export const LAB_PRESETS: readonly LabPresetDefinition[] = [
  {
    id: 'git',
    packages: ['git', 'bash', 'tree'],
    probeBin: 'git',
    label: { zh: 'Git 套件', en: 'Git Kit' },
    description: {
      zh: '安装 git、bash、tree，并初始化 ~/git-lab 练习目录与默认 git 用户配置',
      en: 'Installs git, bash, tree and sets up ~/git-lab with default git identity',
    },
    initScript: [
      'git config --global user.name "Socratic Learner"',
      'git config --global user.email "learner@socratic.local"',
      'git config --global init.defaultBranch main',
      'mkdir -p ~/git-lab',
    ].join(' && '),
  },
  {
    id: 'python',
    packages: ['python3'],
    probeBin: 'python3',
    label: { zh: 'Python 3', en: 'Python 3' },
    description: {
      zh: '安装 Python 3 运行时，适合脚本与语言机制实验',
      en: 'Installs Python 3 runtime for interactive experiments',
    },
  },
  {
    id: 'systems',
    packages: ['gcc', 'musl-dev', 'make', 'file'],
    probeBin: 'gcc',
    label: { zh: 'C / 系统', en: 'C / Sys' },
    description: {
      zh: '安装 gcc、musl-dev、make、file，用于编译 C 程序与底层实验',
      en: 'Installs gcc, musl-dev, make, file for compiling C and systems labs',
    },
  },
  {
    id: 'network',
    packages: ['jq', 'bind-tools', 'netcat-openbsd', 'iproute2'],
    probeBin: 'jq',
    label: { zh: '网络 / CLI', en: 'Net / CLI' },
    description: {
      zh: '安装 jq、dig/nslookup、nc、iproute2 等网络与数据处理工具',
      en: 'Installs jq, bind-tools, netcat, iproute2',
    },
  },
];

export const MESSAGES = {
  zh: {
    appName: 'Socratic Lab',
    appSubtitle: '本地优先 AI 学习工作台',
    connecting: '正在连接 Socratic Lab...',
    newSession: '新建学习会话',
    searchHistory: '搜索学习记录...',
    noSessionsYet: '还没有学习记录，点击上方按钮开始吧！',
    noMatchingSessions: '未找到匹配的会话。',
    sqliteStorage: 'SQLite 本地存储',
    lock: '锁定',
    deleteSession: '删除会话',
    confirmDelete: '确认',
    cancel: '取消',
    renameSession: '重命名',
    exportNotes: '导出笔记',
    skillMapTitle: '技能掌握图谱',
    skillMapFocus: '当前重点',
    skillMapRefresh: '让导师更新进度',
    probingModels: '探测模型...',
    dragResizeHint: '拖拽调整分栏宽度',
    socraticMode: '苏格拉底',
    directMode: '直接问答',
    tutorTab: '导师',
    terminalTab: '实践终端',
    labToggle: '实践终端',
    collapseLab: '收起实践终端',
    showLab: '展开实践终端',
    notInstalled: '未安装',
    notInstalledBanner: '未在本机 PATH 中检测到',
    welcomeBadge: 'Jane Street 苏格拉底教学法 + Unkernel 浏览器 Linux',
    welcomeTitle: '在提问、预测与动手实验中真正掌握知识',
    welcomeSubtitle:
      '选择一个主题或在下方输入你想学的内容。本地 AI 导师会先做简短诊断并生成 0–5 技能图谱，一次只提一个聚焦问题，并与右侧真实 Linux 终端联动验证。',
    tutorRoleName: '苏格拉底导师',
    thinkingActive: '正在思考...',
    reasoningTrace: '查看推理过程',
    waitingStream: '等待模型流式输出...',
    tutorReasoning: '导师正在组织引导问题...',
    attachedOutputTitle: '已附带实践终端输出',
    attachedNextBanner: '下一条消息将附带以下终端输出',
    autoAttachOn: '自动同步终端输出：开',
    autoAttachOff: '附带终端输出',
    composerEmptyPlaceholder:
      '今天想掌握什么主题？（例如：「带我用右侧终端学 Git 内部原理」）',
    composerReplyPlaceholder:
      '回答导师的问题、提出疑惑，或在终端做完实验后把结果发给导师...',
    send: '发送',
    stop: '停止',
    copy: '复制',
    copied: '已复制',
    runInLab: '在终端运行',
    lastRunPrompt: '已在右侧终端执行命令',
    sendLastRunToTutor: '把刚才的终端结果发给导师',
    permissionRequired: '需要工具执行审批',
    sendingDecision: '提交中...',
    // Auth Gate
    authTitle: 'Socratic Lab',
    authSubtitle: '本地优先安全学习工作台',
    authProtectedTitle: '远程访问保护已启用',
    authTokenLabel: '本地访问令牌',
    authTokenPlaceholder: '粘贴本机 data/.access-token 中的令牌',
    authVerifying: '验证中...',
    authUnlock: '解锁工作台',
    // Terminal Lab
    labTitle: '实践终端',
    labLive: 'Unkernel 运行中',
    labBooting: '启动中...',
    labProvisioning: '配置工具中...',
    labUnsupported: '浏览器不支持',
    labError: '启动失败',
    labStopped: '已停止',
    distroAlpine: 'Alpine Linux（支持 apk + 持久化）',
    distroBase: '基础 Linux（离线秒启）',
    reboot: '重启',
    boot: '启动',
    clear: '清屏',
    resetDisk: '重置磁盘',
    resetDiskTitle: '清空浏览器 IndexedDB 持久化磁盘并重新初始化',
    freshSandbox: '新场景',
    freshSandboxTitle: '清空并重建 ~/sandbox 练习目录（保留已安装的工具包）',
    sendToTutor: '发给导师',
    sendToTutorTitle: '将最近终端输出附带到导师输入框',
    labHint: '提示：终端内可直接运行 `tutor 你的问题` 或 `命令 | tutor 帮我分析` 直接向导师提问',
    labEmptyOutputError: '终端暂无可发送的输出，请先在右侧终端运行一条命令。',
    labUnsupportedTitle: '当前浏览器不支持 Unkernel 所需的 WebAssembly JSPI。',
    labUnsupportedHint: '请使用 Chrome/Edge 137+、Firefox 153+ 或 Safari 27+。',
    labToolsLabel: '工具包：',
    labInstalled: '已就绪',
    labInstalling: '安装中...',
    labClickInstall: '点击安装',
    labSuggestInstall: '当前主题建议安装',
    labInstallNow: '一键安装',
    justNow: '刚刚',
    minsAgo: (n: number) => `${n} 分钟前`,
    hoursAgo: (n: number) => `${n} 小时前`,
    shareOutputDefaultPrompt: '这是我刚才在右侧 Linux 终端运行的结果，我应该重点观察什么？',
  },
  en: {
    appName: 'Socratic Lab',
    appSubtitle: 'Local-First AI Learning Workbench',
    connecting: 'Connecting to Socratic Lab...',
    newSession: 'New Learning Session',
    searchHistory: 'Search history...',
    noSessionsYet: 'No learning sessions yet. Start one above!',
    noMatchingSessions: 'No matching sessions.',
    sqliteStorage: 'SQLite Local Storage',
    lock: 'Lock',
    deleteSession: 'Delete session',
    confirmDelete: 'Delete',
    cancel: 'Cancel',
    renameSession: 'Rename',
    exportNotes: 'Export .md',
    skillMapTitle: 'Skill Mastery Map',
    skillMapFocus: 'Focus',
    skillMapRefresh: 'Ask tutor to refresh',
    probingModels: 'Probing models...',
    dragResizeHint: 'Drag to resize panes',
    socraticMode: 'Socratic',
    directMode: 'Direct',
    tutorTab: 'Tutor',
    terminalTab: 'Terminal',
    labToggle: 'Lab',
    collapseLab: 'Collapse Practice Lab',
    showLab: 'Show Practice Lab',
    notInstalled: 'Not installed',
    notInstalledBanner: 'is not installed in PATH on this machine.',
    welcomeBadge: 'Jane Street Socratic Method + Unkernel Linux Lab',
    welcomeTitle: 'Learn by reasoning, predicting, and experimenting.',
    welcomeSubtitle:
      'Pick a topic below or type your own. Your local AI tutor runs a short diagnostic, maps your subskills (0–5), asks one focused question at a time, and pairs with the live Linux terminal beside you.',
    tutorRoleName: 'Socratic Tutor',
    thinkingActive: 'Thinking...',
    reasoningTrace: 'Reasoning trace',
    waitingStream: 'Waiting for response stream...',
    tutorReasoning: 'Tutor is reasoning...',
    attachedOutputTitle: 'Attached Practice Lab Terminal Output',
    attachedNextBanner: 'Terminal output attached to next message',
    autoAttachOn: 'Auto-sync Lab Output: ON',
    autoAttachOff: 'Attach Lab Output',
    composerEmptyPlaceholder:
      'What do you want to master today? (e.g. "Teach me Git internals using the terminal")',
    composerReplyPlaceholder:
      'Answer the tutor, ask a follow-up, or share your terminal experiment...',
    send: 'Send',
    stop: 'Stop',
    copy: 'Copy',
    copied: 'Copied',
    runInLab: 'Run in Lab',
    lastRunPrompt: 'Command executed in Practice Lab',
    sendLastRunToTutor: 'Send terminal result to Tutor',
    permissionRequired: 'Tool Permission Required',
    sendingDecision: 'Sending...',
    // Auth Gate
    authTitle: 'Socratic Lab',
    authSubtitle: 'Protected Local-First Learning Workbench',
    authProtectedTitle: 'Remote Access Protection Active',
    authTokenLabel: 'Local Access Token',
    authTokenPlaceholder: 'Paste token from data/.access-token',
    authVerifying: 'Verifying...',
    authUnlock: 'Unlock Workbench',
    // Terminal Lab
    labTitle: 'Practice Lab',
    labLive: 'Unkernel Live',
    labBooting: 'Booting...',
    labProvisioning: 'Provisioning...',
    labUnsupported: 'Unsupported',
    labError: 'Error',
    labStopped: 'Stopped',
    distroAlpine: 'Alpine Linux (apk + persistent)',
    distroBase: 'Base Linux (instant offline)',
    reboot: 'Reboot',
    boot: 'Boot',
    clear: 'Clear',
    resetDisk: 'Reset Disk',
    resetDiskTitle: 'Clear persistent IndexedDB disk and reboot fresh',
    freshSandbox: 'Fresh Lab',
    freshSandboxTitle: 'Reset ~/sandbox working directory (keeps installed toolkits)',
    sendToTutor: 'Send to Tutor',
    sendToTutorTitle: 'Send recent terminal output to the Socratic Tutor',
    labHint: 'Tip: run `tutor <question>` or `<cmd> | tutor <question>` directly inside Linux',
    labEmptyOutputError: 'Terminal buffer is empty — run a command in Practice Lab first.',
    labUnsupportedTitle: 'This browser does not support WebAssembly JSPI required by Unkernel.',
    labUnsupportedHint: 'Use Chrome/Edge 137+, Firefox 153+, or Safari 27+.',
    labToolsLabel: 'Toolkits:',
    labInstalled: 'Ready',
    labInstalling: 'Installing...',
    labClickInstall: 'Install',
    labSuggestInstall: 'Recommended toolkit for this topic:',
    labInstallNow: 'Install Now',
    justNow: 'just now',
    minsAgo: (n: number) => `${n}m ago`,
    hoursAgo: (n: number) => `${n}h ago`,
    shareOutputDefaultPrompt:
      'Here is what I got in the Practice Lab terminal. What should I look at next?',
  },
} as const;

export type UiMessages = (typeof MESSAGES)[Locale];
