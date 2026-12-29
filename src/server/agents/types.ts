import type {
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  AgentModelOption,
  ApprovalOption,
  ToolCallRecord,
  UsageInfo,
} from '../../shared/types.js';

export interface PendingApprovalInput {
  toolCallId?: string;
  title: string;
  kind?: string;
  description?: string;
  command?: string;
  rawInput?: unknown;
  options: ApprovalOption[];
}

export type AdapterTurnEvent =
  | { type: 'thinking_delta'; delta: string }
  | { type: 'text_delta'; delta: string }
  | { type: 'tool_call'; toolCall: ToolCallRecord }
  | { type: 'usage'; usage: UsageInfo }
  | { type: 'session_info'; title?: string };

export interface StartAgentSessionResult {
  remoteSessionId: string;
  models: AgentModelOption[];
  currentModelId?: string;
  effortOptions?: AgentEffortOption[];
  currentEffort?: string;
  resumed: boolean;
}

export interface SendTurnOptions {
  remoteSessionId: string;
  prompt: string;
  modelId?: string | null;
  reasoningEffort?: string | null;
  emit: (event: AdapterTurnEvent) => void;
  requestApproval: (input: PendingApprovalInput) => Promise<string>;
}

export interface AgentAdapter {
  readonly id: AgentId;
  describe(): Promise<AgentDescriptor>;
  probeModels?(
    cwd: string,
    modelId?: string | null,
    forceRefresh?: boolean,
  ): Promise<{
    models: AgentModelOption[];
    defaultModelId?: string;
    effortOptions?: AgentEffortOption[];
    defaultEffort?: string;
  }>;
  startSession(opts: {
    cwd: string;
    modelId?: string | null;
    reasoningEffort?: string | null;
    resumeRemoteSessionId?: string | null;
  }): Promise<StartAgentSessionResult>;
  sendTurn(opts: SendTurnOptions): Promise<{ stopReason?: string }>;
  cancelTurn(remoteSessionId: string): Promise<void>;
  dispose(): Promise<void>;
}
