import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

interface Options {
  language: 'zh' | 'en';
  voice: string;
  signal: AbortSignal;
}

interface Engine {
  synthesize(text: string, options: Options): Promise<{ audio: Float32Array; cutShort: boolean }>;
}

// The 1.0.0 npm tarball omits its declared TypeScript definitions.
interface Runtime {
  NeuTTSMini: { open(options: { modelDir: string; compute: 'cpu' }): Promise<Engine> };
  splitText(text: string, options: { language: string }): string[];
  encodeWav(audio: Float32Array): Uint8Array;
}

const require = createRequire(import.meta.url);
let loading: Promise<Engine> | undefined;

async function synthesize(text: string, options: Options) {
  const runtime = require('neuttsjs') as Runtime;
  const data = process.env.SOCRATIC_DATA_DIR || resolve(process.env.SOCRATIC_WORKSPACE_DIR || '.', 'data');
  loading ??= runtime.NeuTTSMini.open({
    modelDir: resolve(data, 'neutts'),
    compute: 'cpu',
  }).catch((error) => {
    loading = undefined;
    throw error;
  });
  const engine = await loading;
  const parts: Float32Array[] = [];
  for (const piece of runtime.splitText(text, { language: options.language })) {
    options.signal.throwIfAborted();
    const result = await engine.synthesize(piece, options);
    if (result.cutShort) throw new Error('Speech exceeded the model duration limit');
    parts.push(result.audio);
  }
  const samples = new Float32Array(parts.reduce((size, part) => size + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    samples.set(part, offset);
    offset += part.length;
  }
  return runtime.encodeWav(samples);
}

export function speechRoutes(render = synthesize) {
  const routes = new Hono();
  routes.post('/', bodyLimit({ maxSize: 4096 }), async (c) => {
    if (c.req.header('content-type')?.split(';')[0] !== 'application/json') {
      return c.json({ error: 'Expected JSON' }, 415);
    }
    const body = await c.req.json().catch(() => null);
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (!text || text.length > 240 || text.includes('\0')) {
      return c.json({ error: 'Invalid speech text' }, 400);
    }
    const language = /\p{Script=Han}/u.test(text) ? 'zh' : 'en';
    const voice = language === 'zh' ? process.env.NEUTTS_ZH_VOICE || 'mei' : 'amelia';
    try {
      const wav = await render(text, { language, voice, signal: c.req.raw.signal });
      return c.body(new Uint8Array(wav), 200, {
        'Content-Type': 'audio/wav',
        'Cache-Control': 'no-store',
      });
    } catch (error) {
      if (!c.req.raw.signal.aborted) console.error('NeuTTS synthesis failed', error);
      return c.json({ error: 'NeuTTS unavailable' }, 503);
    }
  });
  return routes;
}
