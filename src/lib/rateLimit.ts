import { createHash } from "crypto";
import type { NextRequest } from "next/server";

// Must match SESSION_COOKIE in lib/auth.ts (kept local so this file has no dependency on next/headers).
const SESSION_COOKIE_NAME = "mudra_session";

// Lightweight sliding-window limiter. State is per server instance (see db/NEON_SETUP.md):
// on Vercel each warm lambda keeps its own counters, so this is credit protection, not a hard quota.
// The whole-instance Sarvam ceiling is deliberately low for that reason.

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

/** 6 Sarvam calls per 10 minutes per non-admin user (burst guard; persistent daily/lifetime cap also applies). */
export const SARVAM_LIMIT: RateLimitOptions = { limit: 15, windowMs: 10 * 60 * 1000 };
/** Higher 10-minute burst limit for admin testing. */
export const SARVAM_ADMIN_BURST_LIMIT: RateLimitOptions = { limit: 60, windowMs: 10 * 60 * 1000 };
/** Per-IP ceiling across all accounts on that IP to stop multi-account credit drain. */
export const SARVAM_IP_LIMIT: RateLimitOptions = { limit: 90, windowMs: 10 * 60 * 1000 };
/** Whole-instance ceiling so many distinct IPs cannot drain the credit balance together. */
export const SARVAM_GLOBAL_LIMIT: RateLimitOptions = { limit: 80, windowMs: 10 * 60 * 1000 };
/** Strict signup cap per IP to prevent throwaway account farming. */
export const SIGNUP_IP_LIMIT: RateLimitOptions = { limit: 30, windowMs: 60 * 60 * 1000 };
/** Sign-in attempts per email address, whatever IP they come from. */
export const SIGNIN_EMAIL_LIMIT: RateLimitOptions = { limit: 10, windowMs: 10 * 60 * 1000 };
/** Database writes (sessions, scans, logs, profile) per verified user. */
export const DB_WRITE_LIMIT: RateLimitOptions = { limit: 60, windowMs: 10 * 60 * 1000 };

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

/** Reads the bucket without recording a hit (used to reject before doing expensive work). */
export function rateLimitPeek(key: string, options: RateLimitOptions): RateLimitResult {
  const now = Date.now();
  const cutoff = now - options.windowMs;
  const hits = (store().get(key) ?? []).filter((t) => t > cutoff);
  if (hits.length >= options.limit) {
    return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((hits[0] + options.windowMs - now) / 1000)) };
  }
  return { allowed: true, remaining: options.limit - hits.length, retryAfterSec: 0 };
}

function cleanIp(value: string | null | undefined): string {
  const ip = (value ?? "").trim();
  // Bound the length so a hostile header cannot create huge map keys.
  return ip && ip.length <= 64 ? ip : "";
}

/**
 * The caller's IP for rate limiting.
 * Order: the platform-owned header (Vercel overwrites it, the client cannot set it), then x-real-ip,
 * then the RIGHTMOST x-forwarded-for entry (the one appended by the nearest proxy). The leftmost
 * x-forwarded-for entry is whatever the client typed, so it is never used.
 */
export function clientIp(req: NextRequest): string {
  const platform = cleanIp(req.headers.get("x-vercel-forwarded-for")?.split(",")[0]);
  if (platform) return platform;
  const real = cleanIp(req.headers.get("x-real-ip"));
  if (real) return real;
  const chain = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((part) => cleanIp(part))
    .filter(Boolean);
  return chain.length ? chain[chain.length - 1] : "unknown";
}

/**
 * Rate-limit key. With a `verifiedUserId` (looked up from the session in the database) the key is
 * per-user. Without one it falls back to the old behaviour: hash of the session cookie, else IP.
 * The cookie fallback is NOT verified, so credit-spending routes must pass the verified user id.
 */
export function rateLimitKey(req: NextRequest, verifiedUserId?: string | null): string {
  if (verifiedUserId) return `u:${verifiedUserId}`;
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    return `s:${createHash("sha256").update(token).digest("hex").slice(0, 32)}`;
  }
  return `ip:${clientIp(req)}`;
}
