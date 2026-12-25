import { createHash } from "crypto";
import type { NextRequest } from "next/server";

// Must match SESSION_COOKIE in lib/auth.ts (kept local so this file has no dependency on next/headers).
const SESSION_COOKIE_NAME = "mudra_session";

// Lightweight sliding-window limiter. State is per server instance (see db/NEON_SETUP.md):
// on Vercel each warm lambda keeps its own counters, so this is credit protection, not a hard quota.

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/** 45 Sarvam calls per 10 minutes per user/IP. */
export const SARVAM_LIMIT: RateLimitOptions = { limit: 45, windowMs: 10 * 60 * 1000 };
/** Per-IP ceiling across all sessions on that IP (higher, since a venue or office shares one IP). */
export const SARVAM_IP_LIMIT: RateLimitOptions = { limit: 150, windowMs: 10 * 60 * 1000 };
/** Whole-instance ceiling so many distinct IPs cannot drain the credit balance together. */
export const SARVAM_GLOBAL_LIMIT: RateLimitOptions = { limit: 400, windowMs: 10 * 60 * 1000 };

const MAX_KEYS = 5000;

type Store = Map<string, number[]>;
const globalRef = globalThis as typeof globalThis & { __mudraRateLimit?: Store };

function store(): Store {
  if (!globalRef.__mudraRateLimit) globalRef.__mudraRateLimit = new Map();
  return globalRef.__mudraRateLimit;
}

export function rateLimit(key: string, options: RateLimitOptions = SARVAM_LIMIT): RateLimitResult {
  const now = Date.now();
  const cutoff = now - options.windowMs;
  const map = store();

  const hits = (map.get(key) ?? []).filter((t) => t > cutoff);

  if (hits.length >= options.limit) {
    map.set(key, hits);
    const retryAfterSec = Math.max(1, Math.ceil((hits[0] + options.windowMs - now) / 1000));
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  hits.push(now);
  map.delete(key);
  map.set(key, hits); // re-insert so the Map stays ordered by recency

  if (map.size > MAX_KEYS) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }

  return { allowed: true, remaining: options.limit - hits.length, retryAfterSec: 0 };
}

export function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * Per-user key when the request carries a session cookie, otherwise per-IP.
 * The cookie is hashed, not looked up, so this costs no database query. A forged cookie could
 * open a fresh per-session bucket, which is why callers also charge the IP and global buckets.
 */
export function rateLimitKey(req: NextRequest): string {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    return `s:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
  }
  return `ip:${clientIp(req)}`;
}
