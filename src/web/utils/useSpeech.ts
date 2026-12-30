import { useCallback, useEffect, useRef, useState } from 'react';
import { showToast } from '../components/ToastHost.js';
import { speechChunks } from './speechText.js';

async function requestAudio(text: string, context: AudioContext, signal: AbortSignal) {
  const response = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal,
  });
  if (!response.ok) throw new Error('Speech unavailable');
  return context.decodeAudioData(await response.arrayBuffer());
}

export function useSpeech(sessionId: string | undefined, zh: boolean) {
  const active = useRef<AbortController | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);
  const stop = useCallback(() => {
    active.current?.abort();
    active.current = null;
    setPlaying(null);
  }, []);
  useEffect(() => stop, [sessionId, stop]);

  async function toggle(id: string, content: string) {
    stop();
    if (playing === id) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setPlaying(id);
    try {
      const chunks = speechChunks(content);
      if (!chunks.length) {
        showToast(zh ? '没有可朗读的文字' : 'No text to read', 'error');
        return;
      }
      const context = new AudioContext();
      signal.addEventListener('abort', () => void context.close(), { once: true });
      await context.resume();
      let ended = Promise.resolve();
      for (const chunk of chunks) {
        signal.throwIfAborted();
        const buffer = await requestAudio(chunk, context, signal);
        await ended;
        signal.throwIfAborted();
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        ended = new Promise<void>((resolve) => {
          const finish = () => {
            signal.removeEventListener('abort', finish);
            resolve();
          };
          signal.addEventListener('abort', finish);
          source.onended = finish;
        });
        source.start();
      }
      await ended;
    } catch {
      if (!signal.aborted) {
        showToast(zh ? '朗读失败，请检查 NeuTTS 模型和浏览器音频权限' :
          'Playback failed. Check NeuTTS models and browser audio permissions.', 'error');
      }
    } finally {
      if (active.current === controller) stop();
    }
  }

  return { playing, toggle };
}
