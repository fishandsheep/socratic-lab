import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale, VoiceStatusResponse } from '../../shared/types.js';
import { api } from '../api.js';

export type VoiceEngineKind = 'cloud' | 'browser-cloud' | 'unsupported';
export type VoiceCaptureState = 'idle' | 'listening' | 'transcribing';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

export interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

export interface SpeechRecognitionResultListLike {
  length: number;
  [index: number]: SpeechRecognitionResultLike | undefined;
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultListLike;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstanceLike;

const CJK_CHAR_REGEX = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

const CANDIDATE_AUDIO_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/ogg;codecs=opus',
];

export function joinTranscriptParts(a: string, b: string): string {
  const left = a.trim();
  const right = b.trim();
  if (!left) return right;
  if (!right) return left;
  const lastChar = left[left.length - 1] ?? '';
  const firstChar = right[0] ?? '';
  if (CJK_CHAR_REGEX.test(lastChar) || CJK_CHAR_REGEX.test(firstChar)) {
    return `${left}${right}`;
  }
  return `${left} ${right}`;
}

export function extractSpeechRecognitionTranscript(
  results: SpeechRecognitionResultListLike,
): { finalText: string; interimText: string; combined: string } {
  let finalText = '';
  let interimText = '';
  let lastFinalChunk = '';

  for (let i = 0; i < results.length; i += 1) {
    const res = results[i];
    if (!res || res.length === 0) continue;
    const chunk = (res[0]?.transcript ?? '').trim();
    if (!chunk) continue;

    if (res.isFinal) {
      // Android Chrome occasionally emits consecutive duplicate final segments
      if (chunk !== lastFinalChunk) {
        finalText = joinTranscriptParts(finalText, chunk);
        lastFinalChunk = chunk;
      }
    } else {
      interimText = joinTranscriptParts(interimText, chunk);
    }
  }

  return {
    finalText,
    interimText,
    combined: joinTranscriptParts(finalText, interimText),
  };
}

export function formatRecordingDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function pickSupportedRecordingMimeType(): string {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return '';
  }
  if (typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of CANDIDATE_AUDIO_MIME_TYPES) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface VoiceSupportInfo {
  isSecureContext: boolean;
  hasWebSpeech: boolean;
  hasMediaRecorder: boolean;
}

export function getVoiceInputSupport(): VoiceSupportInfo {
  if (typeof window === 'undefined') {
    return { isSecureContext: true, hasWebSpeech: false, hasMediaRecorder: false };
  }
  const hasWebSpeech = getSpeechRecognitionCtor() !== null;
  const hasMediaRecorder =
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia);
  return {
    isSecureContext: window.isSecureContext !== false,
    hasWebSpeech,
    hasMediaRecorder,
  };
}

export function resolveVoiceEngine(
  support: VoiceSupportInfo,
  cloudStatus: VoiceStatusResponse | null | undefined,
): VoiceEngineKind {
  if (cloudStatus?.cloudConfigured && support.hasMediaRecorder) {
    return 'cloud';
  }
  if (support.hasWebSpeech) {
    return 'browser-cloud';
  }
  return 'unsupported';
}

function detectSpeechPlatform(): {
  isIos: boolean;
  isIosStandalone: boolean;
  isIosNonSafari: boolean;
  isAndroid: boolean;
} {
  if (typeof navigator === 'undefined') {
    return { isIos: false, isIosStandalone: false, isIosNonSafari: false, isAndroid: false };
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isIosStandalone =
    isIos &&
    (Boolean((navigator as { standalone?: boolean }).standalone) ||
      Boolean(
        typeof window !== 'undefined' &&
          window.matchMedia?.('(display-mode: standalone)').matches,
      ));
  const isIosNonSafari =
    isIos && /CriOS|FxiOS|EdgiOS|OPiOS|MicroMessenger|QQ\/|Weibo|Quark/i.test(ua);
  const isAndroid = /Android|HarmonyOS|OpenHarmony/i.test(ua);
  return { isIos, isIosStandalone, isIosNonSafari, isAndroid };
}

export function mapSpeechError(
  code: string | undefined,
  locale: Locale,
  platform = detectSpeechPlatform(),
): { message: string; suggestCloudSetup: boolean } {
  const zh = locale === 'zh';
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed': {
      const tag = code;
      if (platform.isIosStandalone) {
        return {
          message: zh
            ? `iOS 主屏幕模式不支持内置语音识别 (${tag})，但已允许的麦克风可直接录音。点击下方「配置免费云端 API」即可使用，或在 Safari 标签页中打开。`
            : `iOS Home Screen PWA blocks Web Speech (${tag}), while your mic can still record. Tap "Configure Free Cloud API" below or open in Safari.`,
          suggestCloudSetup: true,
        };
      }
      if (platform.isIosNonSafari) {
        return {
          message: zh
            ? `当前 iOS 浏览器禁止内置语音识别 (${tag})，但已授权的麦克风可正常录音。点击下方「配置免费云端 API」即可直接说话。`
            : `Non-Safari iOS browsers block Web Speech (${tag}), but your granted mic can still record. Tap "Configure Free Cloud API" below.`,
          suggestCloudSetup: true,
        };
      }
      if (platform.isIos) {
        return {
          message: zh
            ? `已允许麦克风，但 iOS 系统语音识别被拒绝 (${tag})：请检查 iPhone「设置 → 通用 → 键盘 → 启用听写」，或直接点下方「配置免费云端 API」改用录音直传（免开听写）。`
            : `iOS speech service rejected (${tag}) even with mic allowed: enable Settings → General → Keyboard → Enable Dictation, or tap "Configure Free Cloud API" below.`,
          suggestCloudSetup: true,
        };
      }
      if (platform.isAndroid) {
        return {
          message: zh
            ? `已允许麦克风，但浏览器内置语音服务不可用 (${tag}，安卓 Chrome 依赖 Google 语音服务)。点下方「配置免费云端 API」改用麦克风录音直传即可绕过此限制。`
            : `Browser speech service blocked (${tag}; Android Chrome requires Google Speech Services). Tap "Configure Free Cloud API" below to record with your granted mic directly.`,
          suggestCloudSetup: true,
        };
      }
      return {
        message: zh
          ? `浏览器内置语音识别服务被拒绝 (${tag}，与麦克风权限相互独立)。点下方「配置免费云端 API」改用麦克风录音直传，或先切换键盘输入。`
          : `Browser speech recognition service denied (${tag}, separate from mic permission). Tap "Configure Free Cloud API" below or switch to keyboard.`,
        suggestCloudSetup: true,
      };
    }
    case 'audio-capture':
      return {
        message: zh
          ? '未检测到可用麦克风设备，请检查系统录音权限。'
          : 'No microphone found. Please check device permissions.',
        suggestCloudSetup: false,
      };
    case 'no-speech':
      return {
        message: zh
          ? '没有检测到清晰语音，请靠近麦克风重试。'
          : 'No speech detected. Please try speaking again.',
        suggestCloudSetup: false,
      };
    case 'network':
      return {
        message: zh
          ? '浏览器内置语音服务连接失败 (network)。点下方「配置免费云端 API」（如 SiliconFlow 国内直连免费额度）即可稳定识别。'
          : 'Browser speech service network error. Tap "Configure Free Cloud API" (Groq / SiliconFlow free tier) below.',
        suggestCloudSetup: true,
      };
    default:
      return {
        message: zh
          ? `语音识别暂时不可用${code ? ` (${code})` : ''}，请重试、配置免费云端 API 或切换键盘输入。`
          : `Voice recognition unavailable${code ? ` (${code})` : ''}. Retry, configure a free cloud API, or switch to keyboard.`,
        suggestCloudSetup: true,
      };
  }
}

export interface UseVoiceInputOptions {
  locale: Locale;
  isMobile?: boolean;
  cloudStatus?: VoiceStatusResponse | null;
  existingDraft: string;
  onDraftReady: (text: string) => void;
  onSendReady: (text: string) => void;
}

export interface UseVoiceInputResult {
  state: VoiceCaptureState;
  engine: VoiceEngineKind;
  liveTranscript: string;
  elapsedSec: number;
  error: string | null;
  suggestCloudSetup: boolean;
  start: () => void;
  stopAndSend: () => void;
  stopToDraft: () => void;
  cancel: () => void;
  clearError: () => void;
}

export function useVoiceInput({
  locale,
  isMobile = false,
  cloudStatus,
  existingDraft,
  onDraftReady,
  onSendReady,
}: UseVoiceInputOptions): UseVoiceInputResult {
  const support = getVoiceInputSupport();
  const engine = resolveVoiceEngine(support, cloudStatus);

  const [state, setState] = useState<VoiceCaptureState>('idle');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [suggestCloudSetup, setSuggestCloudSetup] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const stopIntentRef = useRef<'send' | 'draft' | 'cancel' | null>(null);
  const latestTranscriptRef = useRef('');
  const finalizedRef = useRef(false);
  const stopFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const existingDraftRef = useRef(existingDraft);
  existingDraftRef.current = existingDraft;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  const onDraftReadyRef = useRef(onDraftReady);
  onDraftReadyRef.current = onDraftReady;
  const onSendReadyRef = useRef(onSendReady);
  onSendReadyRef.current = onSendReady;

  const stopElapsedTimer = useCallback(() => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const clearFallbackTimer = useCallback(() => {
    if (stopFallbackTimerRef.current) {
      clearTimeout(stopFallbackTimerRef.current);
      stopFallbackTimerRef.current = null;
    }
  }, []);

  const releaseMediaStream = useCallback(() => {
    const stream = mediaStreamRef.current;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }
  }, []);

  const resetCaptureRefs = useCallback(() => {
    stopElapsedTimer();
    clearFallbackTimer();
    releaseMediaStream();
    recognitionRef.current = null;
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    latestTranscriptRef.current = '';
    setLiveTranscript('');
    setElapsedSec(0);
  }, [clearFallbackTimer, releaseMediaStream, stopElapsedTimer]);

  const startElapsedTimer = useCallback(() => {
    stopElapsedTimer();
    setElapsedSec(0);
    elapsedTimerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  }, [stopElapsedTimer]);

  const deliverTranscript = useCallback(
    (spokenText: string, intent: 'send' | 'draft' | 'cancel' | null) => {
      const cleaned = spokenText.trim();
      if (intent === 'cancel') {
        return;
      }
      if (!cleaned) {
        if (intent === 'send' && existingDraftRef.current.trim()) {
          onSendReadyRef.current(existingDraftRef.current.trim());
          return;
        }
        setError(
          localeRef.current === 'zh'
            ? '未识别到有效语音内容，请重试。'
            : 'No speech recognized. Please try again.',
        );
        return;
      }
      const merged = joinTranscriptParts(existingDraftRef.current, cleaned);
      if (intent === 'send') {
        onSendReadyRef.current(merged);
      } else {
        onDraftReadyRef.current(merged);
      }
    },
    [],
  );

  const finalizeBrowserSpeech = useCallback(() => {
    if (finalizedRef.current) return;
    finalizedRef.current = true;
    const intent = stopIntentRef.current;
    const captured = latestTranscriptRef.current;
    stopIntentRef.current = null;
    resetCaptureRefs();
    setState('idle');
    deliverTranscript(captured, intent);
  }, [deliverTranscript, resetCaptureRefs]);

  const startCloudRecorder = useCallback(async () => {
    const currentSupport = getVoiceInputSupport();
    if (!currentSupport.isSecureContext) {
      setError(
        localeRef.current === 'zh'
          ? '语音输入需要 HTTPS 安全连接（如 Tailscale / Cloudflare Tunnel）或 localhost，当前可先切换键盘输入。'
          : 'Voice input requires HTTPS or localhost. Switch to keyboard input on plain HTTP.',
      );
      return;
    }

    setError(null);
    setSuggestCloudSetup(false);
    stopIntentRef.current = null;
    audioChunksRef.current = [];
    latestTranscriptRef.current = '';
    setLiveTranscript('');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const name = err instanceof DOMException ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError(
          localeRef.current === 'zh'
            ? '浏览器拒绝了麦克风录音权限，请在站点权限中允许麦克风访问后重试。'
            : 'Microphone recording permission denied. Allow microphone access for this site and retry.',
        );
      } else {
        setError(mapSpeechError('audio-capture', localeRef.current).message);
      }
      return;
    }

    mediaStreamRef.current = stream;
    const mimeType = pickSupportedRecordingMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
    } catch {
      releaseMediaStream();
      setError(
        localeRef.current === 'zh'
          ? '当前浏览器不支持音频录制，请切换键盘输入。'
          : 'Audio recording is not supported in this browser.',
      );
      return;
    }

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        audioChunksRef.current.push(ev.data);
      }
    };

    recorder.onerror = () => {
      resetCaptureRefs();
      setState('idle');
      setError(
        localeRef.current === 'zh'
          ? '录音中断，请重试或切换键盘输入。'
          : 'Recording interrupted. Please retry or switch to keyboard.',
      );
    };

    recorder.onstop = () => {
      const intent = stopIntentRef.current;
      stopIntentRef.current = null;
      const chunks = [...audioChunksRef.current];
      const recordedMime = recorder.mimeType || mimeType || 'audio/webm';
      resetCaptureRefs();

      if (intent === 'cancel') {
        setState('idle');
        return;
      }

      const blob = new Blob(chunks, { type: recordedMime });
      if (blob.size < 256) {
        setState('idle');
        deliverTranscript('', intent);
        return;
      }

      setState('transcribing');
      void api
        .transcribeVoice(blob, localeRef.current)
        .then((res) => {
          setState('idle');
          deliverTranscript(res.text, intent ?? 'send');
        })
        .catch((err) => {
          setState('idle');
          const msg = err instanceof Error ? err.message : String(err);
          setError(
            localeRef.current === 'zh'
              ? `云端语音识别失败：${msg}`
              : `Cloud voice transcription failed: ${msg}`,
          );
        });
    };

    recorder.start(250);
    setState('listening');
    startElapsedTimer();
  }, [deliverTranscript, releaseMediaStream, resetCaptureRefs, startElapsedTimer]);

  const startBrowserSpeech = useCallback(() => {
    const currentSupport = getVoiceInputSupport();
    if (!currentSupport.isSecureContext) {
      setError(
        localeRef.current === 'zh'
          ? '语音输入需要 HTTPS 安全连接（如 Tailscale / Cloudflare Tunnel）或 localhost，当前可先切换键盘输入。'
          : 'Voice input requires HTTPS or localhost. Switch to keyboard input on plain HTTP.',
      );
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setError(
        localeRef.current === 'zh'
          ? '当前浏览器不支持内置语音识别；点击下方「配置免费云端 API」即可直接使用麦克风录音识别。'
          : 'This browser does not support Web Speech API. Tap "Configure Free Cloud API" below to use microphone recording.',
      );
      setSuggestCloudSetup(true);
      return;
    }

    setError(null);
    setSuggestCloudSetup(false);
    stopIntentRef.current = null;
    finalizedRef.current = false;
    latestTranscriptRef.current = '';
    setLiveTranscript('');

    const recognition = new Ctor();
    recognition.lang = localeRef.current === 'zh' ? 'zh-CN' : 'en-US';
    // Mobile Safari / Android Chrome frequently reject or drop continuous=true
    recognition.continuous = !isMobileRef.current;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setState('listening');
      startElapsedTimer();
    };

    recognition.onresult = (ev) => {
      const parsed = extractSpeechRecognitionTranscript(ev.results);
      latestTranscriptRef.current = parsed.combined;
      setLiveTranscript(parsed.combined);
    };

    recognition.onerror = (ev) => {
      if (stopIntentRef.current === 'cancel' || ev.error === 'aborted') {
        finalizedRef.current = true;
        stopIntentRef.current = null;
        resetCaptureRefs();
        setState('idle');
        return;
      }
      // If we already captured speech before a benign no-speech timeout, deliver it
      if (ev.error === 'no-speech' && latestTranscriptRef.current.trim()) {
        finalizeBrowserSpeech();
        return;
      }
      finalizedRef.current = true;
      stopIntentRef.current = null;
      resetCaptureRefs();
      setState('idle');
      const mapped = mapSpeechError(ev.error, localeRef.current);
      setError(mapped.message);
      setSuggestCloudSetup(mapped.suggestCloudSetup);
    };

    recognition.onend = () => {
      finalizeBrowserSpeech();
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setState('listening');
      startElapsedTimer();
    } catch {
      resetCaptureRefs();
      setState('idle');
      const mapped = mapSpeechError(undefined, localeRef.current);
      setError(mapped.message);
      setSuggestCloudSetup(mapped.suggestCloudSetup);
    }
  }, [finalizeBrowserSpeech, resetCaptureRefs, startElapsedTimer]);

  const start = useCallback(() => {
    if (state !== 'idle') return;
    const currentSupport = getVoiceInputSupport();
    const resolved = resolveVoiceEngine(currentSupport, cloudStatus);
    if (resolved === 'cloud') {
      void startCloudRecorder();
      return;
    }
    if (resolved === 'browser-cloud') {
      startBrowserSpeech();
      return;
    }
    setError(
      localeRef.current === 'zh'
        ? '当前浏览器不支持内置语音识别；点击下方「配置免费云端 API」即可使用麦克风录音识别，或先切换键盘输入。'
        : 'Browser Web Speech is unavailable. Tap "Configure Free Cloud API" below to record directly with your mic, or switch to keyboard.',
    );
    setSuggestCloudSetup(true);
  }, [cloudStatus, startBrowserSpeech, startCloudRecorder, state]);

  const stopWithIntent = useCallback(
    (intent: 'send' | 'draft' | 'cancel') => {
      if (state !== 'listening') return;
      stopIntentRef.current = intent;

      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          resetCaptureRefs();
          setState('idle');
        }
        return;
      }

      const recognition = recognitionRef.current;
      if (recognition) {
        try {
          if (intent === 'cancel') {
            recognition.abort();
            finalizedRef.current = true;
            stopIntentRef.current = null;
            resetCaptureRefs();
            setState('idle');
          } else {
            recognition.stop();
            clearFallbackTimer();
            stopFallbackTimerRef.current = setTimeout(() => {
              finalizeBrowserSpeech();
            }, 650);
          }
        } catch {
          finalizeBrowserSpeech();
        }
        return;
      }

      resetCaptureRefs();
      setState('idle');
    },
    [clearFallbackTimer, finalizeBrowserSpeech, resetCaptureRefs, state],
  );

  const stopAndSend = useCallback(() => stopWithIntent('send'), [stopWithIntent]);
  const stopToDraft = useCallback(() => stopWithIntent('draft'), [stopWithIntent]);
  const cancel = useCallback(() => stopWithIntent('cancel'), [stopWithIntent]);
  const clearError = useCallback(() => {
    setError(null);
    setSuggestCloudSetup(false);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopIntentRef.current = 'cancel';
      if (stopFallbackTimerRef.current) clearTimeout(stopFallbackTimerRef.current);
      if (elapsedTimerRef.current) clearInterval(elapsedTimerRef.current);
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      if (mediaStreamRef.current) {
        for (const track of mediaStreamRef.current.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
      }
    };
  }, []);

  return {
    state,
    engine,
    liveTranscript,
    elapsedSec,
    error,
    suggestCloudSetup,
    start,
    stopAndSend,
    stopToDraft,
    cancel,
    clearError,
  };
}
