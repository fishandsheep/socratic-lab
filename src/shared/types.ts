export type AgentId = 'antigravity' | 'opencode' | 'codex';

export type TutorMode = 'socratic' | 'direct';

export type Locale = 'zh' | 'en';

export interface LabSetupPlan {
  packages: string[];
  commands?: string[];
  note?: string;
}

export interface LabSetupResult {
  ok: boolean;
  plan: LabSetupPlan;
  exitCode?: number;
  stdout?: string;
  stderr?: string;
  error?: string;
  diskFree?: string;
}

export interface LabRepairResponse {
  diagnosis: string;
  impact: string;
  suggestion: string;
  canRetry: boolean;
  retryPlan?: LabSetupPlan | null;
}

export interface LabEnvironmentState {
  distro: 'alpine' | 'base';
  ready: boolean;
  installedTools: string[];
  apkMirrorReady: boolean;
  workspaceDir?: string;
  diskFreeText?: string;
}

export type AgentStatusState =
  | 'available'
  | 'connected'
  | 'busy'
  | 'unavailable'
  | 'error';

export interface AgentModelOption {
  id: string;
  name: string;
  providerId: string;
  providerName: string;
  displayName: string;
}

export interface AgentEffortOption {
  id: string;
  name: string;
}

export interface AgentDescriptor {
  id: AgentId;
  name: string;
  protocol: 'acp' | 'codex-app-server' | 'opencode-http';
  command: string;
  installed: boolean;
  verifiedOnHost: boolean;
  status: AgentStatusState;
  version?: string;
  models: AgentModelOption[];
  defaultModelId?: string;
  effortOptions: AgentEffortOption[];
  defaultEffort?: string;
  notes?: string;
}

export interface ToolCallRecord {
  id: string;
  title: string;
  kind?: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'denied';
  input?: string;
  output?: string;
}

export interface ApprovalOption {
  id: string;
  label: string;
  kind: 'allow_once' | 'allow_always' | 'deny';
}

export interface ApprovalRequest {
  approvalId: string;
  sessionId: string;
  agentId: AgentId;
  toolCallId?: string;
  title: string;
  kind?: string;
  description?: string;
  command?: string;
  rawInput?: unknown;
  options: ApprovalOption[];
  createdAt: number;
}

export interface UsageInfo {
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  contextUsed?: number;
  contextSize?: number;
}

export interface SkillItem {
  name: string;
  level: number;
  maxLevel: number;
  note?: string;
  isFocus?: boolean;
}

export interface SkillMapSnapshot {
  topic: string;
  overallPercent: number;
  skills: SkillItem[];
  updatedAt: number;
}

export interface ActiveTurnSnapshot {
  messageId: string;
  content: string;
  thinking: string;
  toolCalls: ToolCallRecord[];
  usage: UsageInfo | null;
  statusDetail: string | null;
}

export interface SessionRecord {
  id: string;
  title: string;
  topic: string;
  agentId: AgentId;
  modelId: string | null;
  reasoningEffort: string | null;
  thinkingEnabled: boolean;
  remoteSessionId: string | null;
  tutorMode: TutorMode;
  skillMap?: SkillMapSnapshot | null;
  createdAt: number;
  updatedAt: number;
}

export interface MessageRecord {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  thinking?: string | null;
  toolCalls?: ToolCallRecord[];
  terminalContext?: string | null;
  usage?: UsageInfo | null;
  createdAt: number;
}

export type StreamEvent =
  | { type: 'connected'; sessionId: string; agentId: AgentId; status: AgentStatusState }
  | { type: 'status'; status: AgentStatusState; detail?: string }
  | {
      type: 'session_info';
      title?: string;
      remoteSessionId?: string;
      models?: AgentModelOption[];
      currentModelId?: string;
      effortOptions?: AgentEffortOption[];
      currentEffort?: string;
    }
  | { type: 'turn_start'; messageId: string }
  | { type: 'turn_snapshot'; snapshot: ActiveTurnSnapshot }
  | { type: 'thinking_delta'; messageId: string; delta: string }
  | { type: 'text_delta'; messageId: string; delta: string }
  | { type: 'tool_call'; messageId: string; toolCall: ToolCallRecord }
  | { type: 'approval_required'; approval: ApprovalRequest }
  | { type: 'approval_resolved'; approvalId: string; decision: string }
  | { type: 'usage'; usage: UsageInfo }
  | { type: 'skill_map'; skillMap: SkillMapSnapshot }
  | { type: 'lab_setup'; plan: LabSetupPlan }
  | { type: 'turn_done'; messageId: string; stopReason?: string; message: MessageRecord }
  | { type: 'error'; message: string; recoverable?: boolean };

export interface AuthStatusResponse {
  authenticated: boolean;
  authRequired: boolean;
  isLoopback: boolean;
  remoteAccessNote: string;
}
