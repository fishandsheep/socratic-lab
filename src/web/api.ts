import type { TutorId, TutorSelection } from '../shared/types.js';
import type {
  ActiveTurnSnapshot,
  AgentDescriptor,
  AgentEffortOption,
  AgentId,
  ApprovalRequest,
  AuthStatusResponse,
  LabEnvironmentState,
  LabRepairResponse,
  LabSetupResult,
  LearnerRolePreset,
  LearningDepth,
  Locale,
  MessageRecord,
  SessionRecord,
  StreamEvent,
  SuggestedTopicItem,
  TutorMode,
  UserProfile,
  UserProfileInput,
  VoiceConfigInput,
  VoiceStatusResponse,
  VoiceTranscribeResponse,
} from '../shared/types.js';

export class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    throw new ApiError(res.status, data.error || data.message || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export interface LabDistroDescriptor {
  id: 'base' | 'alpine';
  name: string;
  ready: boolean;
  sizeBytes: number | null;
  url?: string;
  description: string;
}

export const api = {
  getAuthStatus(): Promise<AuthStatusResponse> {
    return requestJson('/api/auth/status');
  },

  login(token: string): Promise<{ ok: boolean; status: AuthStatusResponse }> {
    return requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ token }),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return requestJson('/api/auth/logout', { method: 'POST' });
  },

  listAgents(): Promise<{ agents: AgentDescriptor[] }> {
    return requestJson('/api/agents');
  },

  probeAgent(
    id: AgentId,
    modelId?: string | null,
    forceRefresh = false,
  ): Promise<{
    agent: AgentDescriptor;
    modelId?: string | null;
    effortOptions: AgentEffortOption[];
    defaultEffort?: string;
  }> {
    return requestJson(`/api/agents/${encodeURIComponent(id)}/probe`, {
      method: 'POST',
      body: JSON.stringify({ modelId, forceRefresh }),
    });
  },

  listSessions(): Promise<{ sessions: SessionRecord[] }> {
    return requestJson('/api/sessions');
  },

  getProfile(): Promise<{ profile: UserProfile }> {
    return requestJson('/api/profile');
  },

  updateProfile(patch: Partial<UserProfileInput>): Promise<{ profile: UserProfile }> {
    return requestJson('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  },

  refreshStarterTopics(input: {
    agentId: AgentId;
    modelId?: string | null;
    locale: Locale;
    excludeTitles?: string[];
    focusDomain?: string | null;
  }): Promise<{ topics: SuggestedTopicItem[] }> {
    return requestJson('/api/topics/refresh', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  createSession(input: {
    title?: string;
    topic?: string;
    agentId: AgentId;
    modelId?: string | null;
    reasoningEffort?: string | null;
    thinkingEnabled?: boolean;
    tutorMode?: TutorMode;
    tutorSelection?: TutorSelection;
    recommendedTutor?: TutorId;
    learningDepth?: LearningDepth;
    depthConfirmed?: boolean;
  }): Promise<{ session: SessionRecord }> {
    return requestJson('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getSession(id: string): Promise<{
    session: SessionRecord;
    messages: MessageRecord[];
    running: boolean;
    activeTurn: ActiveTurnSnapshot | null;
    pendingApprovals: ApprovalRequest[];
  }> {
    return requestJson(`/api/sessions/${encodeURIComponent(id)}`);
  },

  updateSession(
    id: string,
    patch: Partial<{
      title: string;
      topic: string;
      agentId: AgentId;
      modelId: string | null;
      reasoningEffort: string | null;
      thinkingEnabled: boolean;
      tutorMode: TutorMode;
      tutorSelection: TutorSelection;
      learningDepth: LearningDepth;
      depthConfirmed: boolean;
    }>,
  ): Promise<{ session: SessionRecord }> {
    return requestJson(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteSession(id: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  sendMessage(
    sessionId: string,
    content: string,
    options?: {
      edit?: { messageId: string; lastId: string };
      terminalContext?: string | null;
      labEnv?: LabEnvironmentState | null;
      locale?: Locale;
      isConceptEntry?: boolean;
    },
  ): Promise<{
    userMessage: MessageRecord;
    assistantMessageId: string;
    session: SessionRecord;
  }> {
    return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        content,
        edit: options?.edit,
        terminalContext: options?.terminalContext || undefined,
        labEnv: options?.labEnv || undefined,
        locale: options?.locale || 'zh',
        isConceptEntry: options?.isConceptEntry ? true : undefined,
      }),
    });
  },

  cancelTurn(sessionId: string): Promise<{ ok: boolean }> {
    return requestJson(`/api/sessions/${encodeURIComponent(sessionId)}/cancel`, {
      method: 'POST',
    });
  },

  resolveApproval(
    sessionId: string,
    approvalId: string,
    optionId: string,
  ): Promise<{ ok: boolean }> {
    return requestJson(
      `/api/sessions/${encodeURIComponent(sessionId)}/approvals/${encodeURIComponent(approvalId)}`,
      {
        method: 'POST',
        body: JSON.stringify({ optionId }),
      },
    );
  },

  listLabDistros(): Promise<{ distros: LabDistroDescriptor[] }> {
    return requestJson('/api/lab/distros');
  },

  prepareLabDistro(name: 'alpine'): Promise<{ ok: boolean; url: string; sizeBytes: number }> {
    return requestJson(`/api/lab/distros/${name}/prepare`, { method: 'POST' });
  },

  repairLabSetup(input: {
    agentId: AgentId;
    modelId?: string | null;
    locale: Locale;
    failed: LabSetupResult;
    labEnv?: LabEnvironmentState | null;
  }): Promise<{ repair: LabRepairResponse }> {
    return requestJson('/api/lab/repair', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getVoiceStatus(): Promise<VoiceStatusResponse> {
    return requestJson('/api/voice/status');
  },

  saveVoiceConfig(input: VoiceConfigInput): Promise<VoiceStatusResponse> {
    return requestJson('/api/voice/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  clearVoiceConfig(): Promise<VoiceStatusResponse> {
    return requestJson('/api/voice/config', {
      method: 'DELETE',
    });
  },

  async transcribeVoice(
    audioBlob: Blob,
    language?: Locale,
  ): Promise<VoiceTranscribeResponse> {
    const form = new FormData();
    const ext = audioBlob.type.includes('mp4')
      ? 'm4a'
      : audioBlob.type.includes('ogg')
        ? 'ogg'
        : audioBlob.type.includes('wav')
          ? 'wav'
          : 'webm';
    form.append('audio', audioBlob, `recording.${ext}`);
    if (language) {
      form.append('language', language);
    }
    const res = await fetch('/api/voice/transcribe', {
      method: 'POST',
      credentials: 'same-origin',
      body: form,
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      throw new ApiError(res.status, data.error || data.message || `HTTP ${res.status}`);
    }
    return (await res.json()) as VoiceTranscribeResponse;
  },
};

export function subscribeSessionEvents(
  sessionId: string,
  onEvent: (event: StreamEvent) => void,
  onError?: () => void,
): () => void {
  const es = new EventSource(`/api/sessions/${encodeURIComponent(sessionId)}/events`, {
    withCredentials: true,
  });

  const eventTypes: StreamEvent['type'][] = [
    'connected',
    'status',
    'session_info',
    'history_edited',
    'turn_start',
    'turn_snapshot',
    'thinking_delta',
    'text_delta',
    'tool_call',
    'approval_required',
    'approval_resolved',
    'usage',
    'skill_map',
    'lab_setup',
    'turn_done',
    'error',
  ];

  for (const type of eventTypes) {
    es.addEventListener(type, (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as StreamEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });
  }

  es.onerror = () => {
    onError?.();
  };

  return () => {
    es.close();
  };
}
