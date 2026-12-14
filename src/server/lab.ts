import {
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';
import type { Context } from 'hono';

export type SupportedDistro = 'alpine';

const ALPINE_UPSTREAM_BASE = 'https://dl-cdn.alpinelinux.org';
const APKINDEX_TTL_MS = 60 * 60 * 1000; // 1 hour cache for APKINDEX.tar.gz

interface CachedDistro {
  name: SupportedDistro;
  path: string;
  size: number;
}

export class LabDistroManager {
  private readonly cacheDir: string;
  private readonly resolved = new Map<SupportedDistro, CachedDistro>();
  private readonly inflight = new Map<SupportedDistro, Promise<CachedDistro>>();

  constructor(dataDir: string) {
    this.cacheDir = join(dataDir, 'unkernel-cache');
  }

  getCached(name: SupportedDistro): CachedDistro | null {
    const item = this.resolved.get(name);
    if (item && existsSync(item.path)) {
      return item;
    }
    return null;
  }

  async ensureDistro(name: SupportedDistro): Promise<CachedDistro> {
    const cached = this.getCached(name);
    if (cached) return cached;

    const existingPromise = this.inflight.get(name);
    if (existingPromise) return existingPromise;

    const promise = (async () => {
      const { fetchDistro } = await import('unkernel/node');
      const filePath = await fetchDistro(name, {
        cacheDir: this.cacheDir,
      });
      const stat = statSync(filePath);
      const entry: CachedDistro = {
        name,
        path: filePath,
        size: stat.size,
      };
      this.resolved.set(name, entry);
      return entry;
    })().finally(() => {
      this.inflight.delete(name);
    });

    this.inflight.set(name, promise);
    return promise;
  }

  async serveRange(c: Context, name: SupportedDistro): Promise<Response> {
    let entry = this.getCached(name);
    if (!entry) {
      entry = await this.ensureDistro(name);
    }

    const total = entry.size;
    const stat = statSync(entry.path);
    const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;

    const baseHeaders: Record<string, string> = {
      'Content-Type': 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      ETag: etag,
      'Cache-Control': 'public, max-age=86400',
      'Cross-Origin-Resource-Policy': 'same-origin',
    };

    if (c.req.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(total),
        },
      });
    }

    const rangeHeader = c.req.header('range');
    if (!rangeHeader) {
      const stream = Readable.toWeb(createReadStream(entry.path)) as ReadableStream;
      return new Response(stream, {
        status: 200,
        headers: {
          ...baseHeaders,
          'Content-Length': String(total),
        },
      });
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (!match) {
      return new Response('Invalid Range', {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }

    const startStr = match[1];
    const endStr = match[2];
    let start: number;
    let end: number;

    if (startStr === '' && endStr !== '') {
      const suffix = Number(endStr);
      start = Math.max(0, total - suffix);
      end = total - 1;
    } else {
      start = Number(startStr);
      end = endStr ? Math.min(total - 1, Number(endStr)) : total - 1;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
      return new Response('Range Not Satisfiable', {
        status: 416,
        headers: { 'Content-Range': `bytes */${total}` },
      });
    }

    const length = end - start + 1;
    const stream = Readable.toWeb(
      createReadStream(entry.path, { start, end }),
    ) as ReadableStream;

    return new Response(stream, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Length': String(length),
        'Content-Range': `bytes ${start}-${end}/${total}`,
      },
    });
  }

  /**
   * Local caching reverse-proxy for Alpine Linux APK repositories so the in-browser
   * Unkernel VM can run `apk add git python3 gcc ...` over `fetchRoutes` without needing
   * an external Wisp WebSocket proxy or hitting CORS restrictions.
   *
   * Strictly allowlisted to `/alpine/*` paths on `dl-cdn.alpinelinux.org`.
   */
  async proxyAlpineApk(c: Context, rawSubpath: string): Promise<Response> {
    const clean = normalize(`/${rawSubpath}`).replace(/\\/g, '/');
    if (
      !clean.startsWith('/alpine/') ||
      clean.includes('..') ||
      !/^\/alpine\/[a-zA-Z0-9._/-]+$/.test(clean)
    ) {
      return c.json({ error: 'Disallowed APK mirror path' }, 400);
    }

    const cacheFile = join(this.cacheDir, 'apk', clean.replace(/^\/+/, ''));
    const isIndex = clean.endsWith('APKINDEX.tar.gz');

    // Serve from local disk cache when fresh
    if (existsSync(cacheFile)) {
      const st = statSync(cacheFile);
      const fresh = !isIndex || Date.now() - st.mtimeMs < APKINDEX_TTL_MS;
      if (fresh) {
        const bytes = readFileSync(cacheFile);
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(bytes.byteLength),
            'Cache-Control': isIndex ? 'public, max-age=3600' : 'public, max-age=31536000, immutable',
            'X-Socratic-Cache': 'HIT',
          },
        });
      }
    }

    const upstreamUrl = `${ALPINE_UPSTREAM_BASE}${clean}`;
    const upstreamRes = await fetch(upstreamUrl, {
      method: c.req.method === 'HEAD' ? 'HEAD' : 'GET',
      redirect: 'follow',
    });

    if (!upstreamRes.ok) {
      return new Response(await upstreamRes.text().catch(() => 'Upstream error'), {
        status: upstreamRes.status,
      });
    }

    if (c.req.method === 'HEAD') {
      return new Response(null, {
        status: 200,
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Length': upstreamRes.headers.get('content-length') || '0',
        },
      });
    }

    const arrBuf = await upstreamRes.arrayBuffer();
    const buf = Buffer.from(arrBuf);
    try {
      mkdirSync(dirname(cacheFile), { recursive: true });
      writeFileSync(cacheFile, buf);
    } catch {
      // Cache write failure is non-fatal
    }

    return new Response(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(buf.byteLength),
        'Cache-Control': isIndex ? 'public, max-age=3600' : 'public, max-age=31536000, immutable',
        'X-Socratic-Cache': 'MISS',
      },
    });
  }
}
