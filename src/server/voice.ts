import type {
  Locale,
  VoiceCloudProvider,
  VoiceStatusResponse,
  VoiceTranscribeResponse,
} from '../shared/types.js';
import type { StoredVoiceConfig } from './db.js';

export const MAX_VOICE_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

export const DEFAULT_VOICE_PROVIDER_META: Record<
  VoiceCloudProvider,
  { label: string; apiUrl: string; model: string }
> = {
  siliconflow: {
    label: 'SiliconFlow SenseVoice',
    apiUrl: 'https://api.siliconflow.cn/v1/audio/transcriptions',
    model: 'FunAudioLLM/SenseVoiceSmall',
  },
  groq: {
    label: 'Groq Whisper',
    apiUrl: 'https://api.groq.com/openai/v1/audio/transcriptions',
    model: 'whisper-large-v3-turbo',
  },
  custom: {
    label: 'Cloud STT',
    apiUrl: '',
    model: 'whisper-large-v3-turbo',
  },
};

export interface ResolvedVoiceSttConfig {
  configured: boolean;
  provider: VoiceCloudProvider | null;
  providerLabel: string | null;
  apiUrl: string | null;
  apiKey: string | null;
  model: string | null;
  source: 'ui' | 'env' | null;
}

export function resolveVoiceSttConfig(
  env: Record<string, string | undefined> = process.env,
  stored?: StoredVoiceConfig | null,
): ResolvedVoiceSttConfig {
  if (stored && stored.apiKey?.trim()) {
    const defaults = DEFAULT_VOICE_PROVIDER_META[stored.provider];
    const apiUrl = stored.apiUrl?.trim() || defaults.apiUrl;
    if (apiUrl) {
      return {
        configured: true,
        provider: stored.provider,
        providerLabel: defaults.label,
        apiUrl,
        apiKey: stored.apiKey.trim(),
        model: stored.model?.trim() || defaults.model,
        source: 'ui',
      };
    }
  }

  const customUrl = env.VOICE_STT_API_URL?.trim();
  const customKey = env.VOICE_STT_API_KEY?.trim();
  if (customUrl && customKey) {
    return {
      configured: true,
      provider: 'custom',
      providerLabel: DEFAULT_VOICE_PROVIDER_META.custom.label,
      apiUrl: customUrl,
      apiKey: customKey,
      model: env.VOICE_STT_MODEL?.trim() || DEFAULT_VOICE_PROVIDER_META.custom.model,
      source: 'env',
    };
  }

  const siliconFlowKey = env.SILICONFLOW_API_KEY?.trim();
  if (siliconFlowKey) {
    return {
      configured: true,
      provider: 'siliconflow',
      providerLabel: DEFAULT_VOICE_PROVIDER_META.siliconflow.label,
      apiUrl:
        env.SILICONFLOW_STT_API_URL?.trim() || DEFAULT_VOICE_PROVIDER_META.siliconflow.apiUrl,
      apiKey: siliconFlowKey,
      model: env.SILICONFLOW_STT_MODEL?.trim() || DEFAULT_VOICE_PROVIDER_META.siliconflow.model,
      source: 'env',
    };
  }

  const groqKey = env.GROQ_API_KEY?.trim();
  if (groqKey) {
    return {
      configured: true,
      provider: 'groq',
      providerLabel: DEFAULT_VOICE_PROVIDER_META.groq.label,
      apiUrl: env.GROQ_STT_API_URL?.trim() || DEFAULT_VOICE_PROVIDER_META.groq.apiUrl,
      apiKey: groqKey,
      model: env.GROQ_STT_MODEL?.trim() || DEFAULT_VOICE_PROVIDER_META.groq.model,
      source: 'env',
    };
  }

  return {
    configured: false,
    provider: null,
    providerLabel: null,
    apiUrl: null,
    apiKey: null,
    model: null,
    source: null,
  };
}

export function getVoiceStatus(
  env: Record<string, string | undefined> = process.env,
  stored?: StoredVoiceConfig | null,
): VoiceStatusResponse {
  const cfg = resolveVoiceSttConfig(env, stored);
  return {
    cloudConfigured: cfg.configured,
    provider: cfg.provider,
    providerLabel: cfg.providerLabel,
    model: cfg.model,
    apiUrl: cfg.apiUrl,
    source: cfg.source,
  };
}

export function normalizeVoiceAudioMeta(
  mimeType?: string | null,
  fileName?: string | null,
): { cleanMime: string; fileName: string } {
  const rawMime = (mimeType || '').split(';')[0]?.trim().toLowerCase() || '';
  const cleanMime = rawMime.startsWith('audio/') ? rawMime : 'audio/webm';

  let ext = 'webm';
  if (cleanMime.includes('mp4') || cleanMime.includes('m4a') || cleanMime.includes('aac')) {
    ext = 'm4a';
  } else if (cleanMime.includes('ogg') || cleanMime.includes('opus')) {
    ext = 'ogg';
  } else if (cleanMime.includes('wav')) {
    ext = 'wav';
  } else if (cleanMime.includes('mpeg') || cleanMime.includes('mp3')) {
    ext = 'mp3';
  } else if (cleanMime.includes('flac')) {
    ext = 'flac';
  }

  const trimmedName = (fileName || '').trim();
  if (trimmedName && /\.(webm|m4a|mp4|ogg|wav|mp3|flac)$/i.test(trimmedName)) {
    return { cleanMime, fileName: trimmedName };
  }
  return { cleanMime, fileName: `recording.${ext}` };
}

export async function transcribeAudioBuffer(options: {
  buffer: Uint8Array;
  mimeType?: string | null;
  fileName?: string | null;
  language?: Locale | null;
  config: ResolvedVoiceSttConfig;
  fetchImpl?: typeof fetch;
}): Promise<VoiceTranscribeResponse> {
  const { buffer, mimeType, fileName, language, config } = options;
  const fetchImpl = options.fetchImpl ?? fetch;

  if (!config.configured || !config.apiUrl || !config.apiKey || !config.provider || !config.model) {
    throw new Error(
      'Cloud voice transcription is not configured. Set SILICONFLOW_API_KEY, GROQ_API_KEY, or VOICE_STT_API_URL + VOICE_STT_API_KEY in .env.',
    );
  }

  if (!buffer || buffer.byteLength === 0) {
    throw new Error('Audio recording is empty');
  }

  if (buffer.byteLength > MAX_VOICE_AUDIO_BYTES) {
    throw new Error('Audio recording exceeds 15 MB limit');
  }

  const meta = normalizeVoiceAudioMeta(mimeType, fileName);
  const blobBytes = new Uint8Array(buffer.byteLength);
  blobBytes.set(buffer);
  const audioBlob = new Blob([blobBytes], { type: meta.cleanMime });

  const form = new FormData();
  form.append('file', audioBlob, meta.fileName);
  form.append('model', config.model);
  form.append('response_format', 'json');
  if (language === 'zh' || language === 'en') {
    form.append('language', language);
  }

  const res = await fetchImpl(config.apiUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      Accept: 'application/json',
    },
    body: form,
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const rawErr = await res.text().catch(() => '');
    let detail = rawErr.slice(0, 240);
    try {
      const parsed = JSON.parse(rawErr) as { error?: { message?: string } | string; message?: string };
      if (typeof parsed.error === 'string') {
        detail = parsed.error;
      } else if (parsed.error?.message) {
        detail = parsed.error.message;
      } else if (parsed.message) {
        detail = parsed.message;
      }
    } catch {
      // keep raw snippet
    }
    throw new Error(
      `${config.providerLabel || 'Cloud STT'} failed (HTTP ${res.status})${detail ? `: ${detail}` : ''}`,
    );
  }

  const contentType = res.headers.get('content-type') || '';
  let text = '';
  if (contentType.includes('application/json')) {
    const data = (await res.json()) as { text?: string };
    text = typeof data.text === 'string' ? data.text.trim() : '';
  } else {
    const rawText = (await res.text()).trim();
    if (rawText.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawText) as { text?: string };
        text = typeof parsed.text === 'string' ? parsed.text.trim() : rawText;
      } catch {
        text = rawText;
      }
    } else {
      text = rawText;
    }
  }

  return {
    text,
    provider: config.provider,
    model: config.model,
  };
}
