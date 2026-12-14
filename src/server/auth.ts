import {
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname } from 'node:path';
import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { AuthStatusResponse } from '../shared/types.js';

const SESSION_COOKIE_NAME = 'socratic_lab_session';
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 5 * 60 * 1000;

interface LoginAttemptRecord {
  count: number;
  resetAt: number;
}

export interface AuthConfig {
  token: string;
  tokenSource: 'env' | 'file' | 'generated';
  tokenFilePath?: string;
  requireAuthLocal: boolean;
}

export function loadOrCreateAccessToken(tokenFilePath: string): AuthConfig {
  const requireAuthLocal =
    process.env.SOCRATIC_REQUIRE_AUTH_LOCAL === 'true' ||
    process.env.SOCRATIC_REQUIRE_AUTH_LOCAL === '1';

  const envToken = process.env.SOCRATIC_ACCESS_TOKEN?.trim();
  if (envToken && envToken.length >= 16) {
    return {
      token: envToken,
      tokenSource: 'env',
      requireAuthLocal,
    };
  }

  if (existsSync(tokenFilePath)) {
    const stored = readFileSync(tokenFilePath, 'utf8').trim();
    if (stored.length >= 16) {
      return {
        token: stored,
        tokenSource: 'file',
        tokenFilePath,
        requireAuthLocal,
      };
    }
  }

  mkdirSync(dirname(tokenFilePath), { recursive: true });
  const generated = randomBytes(24).toString('base64url');
  writeFileSync(tokenFilePath, `${generated}\n`, { mode: 0o600 });
  try {
    chmodSync(tokenFilePath, 0o600);
  } catch {
    // Ignore on filesystems without POSIX permissions
  }

  return {
    token: generated,
    tokenSource: 'generated',
    tokenFilePath,
    requireAuthLocal,
  };
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function deriveCookieValue(token: string): string {
  return createHmac('sha256', token)
    .update('socratic-lab-session-v1')
    .digest('base64url');
}

export function getClientAddress(c: Context): string {
  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  return incoming?.socket?.remoteAddress ?? 'unknown';
}

export function isLoopbackRequest(c: Context): boolean {
  // If any reverse-proxy or tunnel forwarding header is present, treat as remote!
  const proxyHeaders = [
    'x-forwarded-for',
    'forwarded',
    'cf-connecting-ip',
    'x-real-ip',
    'true-client-ip',
    'tailscale-user-login',
  ];
  for (const header of proxyHeaders) {
    if (c.req.header(header)) {
      return false;
    }
  }

  let host = (c.req.header('host') ?? '').toLowerCase();
  if (!host) {
    try {
      host = new URL(c.req.url).host.toLowerCase();
    } catch {
      host = '';
    }
  }
  const hostIsLocal =
    host.startsWith('localhost') ||
    host.startsWith('127.0.0.1') ||
    host.startsWith('[::1]');

  const remoteAddr = getClientAddress(c);
  const addrIsLoopback =
    remoteAddr === '127.0.0.1' ||
    remoteAddr === '::1' ||
    remoteAddr === '::ffff:127.0.0.1';

  // In unit tests (no Node socket), remoteAddr is 'unknown' and host is localhost
  if (remoteAddr === 'unknown') {
    return hostIsLocal;
  }

  return addrIsLoopback && hostIsLocal;
}

export function isSecureRequest(c: Context): boolean {
  const proto = c.req.header('x-forwarded-proto');
  if (proto) {
    return proto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return c.req.url.startsWith('https://');
}

export class AuthManager {
  readonly config: AuthConfig;
  private readonly expectedCookie: string;
  private readonly loginAttempts = new Map<string, LoginAttemptRecord>();

  constructor(config: AuthConfig) {
    this.config = config;
    this.expectedCookie = deriveCookieValue(config.token);
  }

  verifyToken(candidate: string): boolean {
    if (!candidate) return false;
    return safeEqual(candidate.trim(), this.config.token);
  }

  isAuthenticated(c: Context): boolean {
    const authHeader = c.req.header('authorization');
    if (authHeader?.toLowerCase().startsWith('bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (this.verifyToken(bearer)) return true;
    }

    const cookieVal = getCookie(c, SESSION_COOKIE_NAME);
    if (cookieVal && safeEqual(cookieVal, this.expectedCookie)) {
      return true;
    }

    return false;
  }

  requiresAuth(c: Context): boolean {
    if (this.config.requireAuthLocal) return true;
    return !isLoopbackRequest(c);
  }

  getStatus(c: Context): AuthStatusResponse {
    const isLoopback = isLoopbackRequest(c);
    const authRequired = this.requiresAuth(c);
    const authenticated = !authRequired || this.isAuthenticated(c);
    return {
      authenticated,
      authRequired,
      isLoopback,
      remoteAccessNote:
        'Remote/tunnel connections require the local access token over HTTPS (e.g. Tailscale Serve or Cloudflare Tunnel).',
    };
  }

  checkRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
    const now = Date.now();
    const rec = this.loginAttempts.get(key);
    if (!rec || now >= rec.resetAt) {
      return { allowed: true };
    }
    if (rec.count >= MAX_LOGIN_ATTEMPTS) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((rec.resetAt - now) / 1000)),
      };
    }
    return { allowed: true };
  }

  recordFailedAttempt(key: string): void {
    const now = Date.now();
    const rec = this.loginAttempts.get(key);
    if (!rec || now >= rec.resetAt) {
      this.loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      rec.count += 1;
    }
  }

  clearAttempts(key: string): void {
    this.loginAttempts.delete(key);
  }

  issueSessionCookie(c: Context): void {
    setCookie(c, SESSION_COOKIE_NAME, this.expectedCookie, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: isSecureRequest(c),
      path: '/',
      maxAge: 60 * 60 * 24 * 14, // 14 days
    });
  }

  clearSessionCookie(c: Context): void {
    deleteCookie(c, SESSION_COOKIE_NAME, { path: '/' });
  }

  middleware(): MiddlewareHandler {
    return async (c, next) => {
      if (!this.requiresAuth(c)) {
        return next();
      }
      if (this.isAuthenticated(c)) {
        return next();
      }
      return c.json(
        {
          error: 'Authentication required',
          code: 'UNAUTHORIZED',
          message:
            'Remote access to Socratic Lab requires signing in with your local access token.',
        },
        401,
      );
    };
  }
}

export function securityHeadersMiddleware(): MiddlewareHandler {
  return async (c, next) => {
    await next();
    c.header('Cross-Origin-Opener-Policy', 'same-origin');
    c.header('Cross-Origin-Embedder-Policy', 'credentialless');
    c.header('X-Content-Type-Options', 'nosniff');
    c.header('X-Frame-Options', 'DENY');
    c.header('Referrer-Policy', 'no-referrer');
  };
}
