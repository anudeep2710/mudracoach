import { NextResponse, type NextRequest } from "next/server";
import {
  clientIp,
  rateLimit,
  rateLimitKey,
  rateLimitPeek,
  SARVAM_GLOBAL_LIMIT,
  SARVAM_IP_LIMIT,
  SARVAM_LIMIT,
} from "@/lib/rateLimit";
import type { RecordMode, SarvamEnvelope } from "@/lib/types";

export const SARVAM_BASE_URL = "https://api.sarvam.ai";

const PLACEHOLDER_KEY = "your_sarvam_indus_api_key_here";

export const NO_KEY_REASON =
  "Sarvam is not connected on this server (SARVAM_API_KEY is not set), so this is a preview, not a real model result.";

/**
 * The Sarvam key comes ONLY from the server environment.
 * There is no bring-your-own-key path: no request header, body field or cookie can supply a key.
 */
export function getSarvamKey(): string | null {
  const key = process.env.SARVAM_API_KEY?.trim();
  return key && key !== PLACEHOLDER_KEY ? key : null;
}

export function sarvamHeaders(apiKey: string, contentType?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "api-subscription-key": apiKey,
  };
  if (contentType) {
    headers["Content-Type"] = contentType;
  }
  return headers;
}

/**
 * The one response shape for every /api/sarvam/* route: always HTTP 200,
 * `{ mode: "live" | "preview", reason?, data, latencyMs }`.
 * Pass the real measured latency; never a floor, estimate or constant.
 */
export function sarvamResponse<T>(args: {
  mode: RecordMode;
  data: T;
  latencyMs: number;
  reason?: string;
}): NextResponse<SarvamEnvelope<T>> {
  const envelope: SarvamEnvelope<T> = {
    mode: args.mode,
    ...(args.reason ? { reason: args.reason } : {}),
    data: args.data,
    latencyMs: Math.max(0, Math.round(args.latencyMs)),
  };
  return NextResponse.json(envelope, { status: 200 });
}

export type LiveGate = { live: true; apiKey: string } | { live: false; reason: string };

/**
 * Decides whether a route may spend Sarvam credits right now.
 * Call it only when a real upstream call is about to happen (after input validation and cache hits),
 * because each allowed call counts against the per-user, per-IP and whole-instance budgets.
 * Pass the verified `user.id` from `requireUser(req)`.
 */
export function liveGate(req: NextRequest, userId?: string | null): LiveGate {
  const apiKey = getSarvamKey();
  if (!apiKey) return { live: false, reason: NO_KEY_REASON };

  const limited = (retryAfterSec: number, limit: number): LiveGate => ({
    live: false,
    reason: `Rate limit reached (${limit} AI calls per 10 minutes). Try again in about ${Math.ceil(
      retryAfterSec / 60
    )} min. Showing a preview instead.`,
  });
  const busy: LiveGate = {
    live: false,
    reason: "The app is very busy right now. Showing a preview instead; please retry shortly.",
  };

  // `userId` must come from a verified session (requireUser), never from a raw cookie or header.
  // Same key rule in all 7 routes, so one person has ONE shared budget across every AI feature.
  const ownKey = rateLimitKey(req, userId);
  const ipKey = `sarvam:ipcap:${clientIp(req)}`;
  const chargeIp = !ownKey.startsWith("ip:");

  // Look before charging, so a call that is refused by one bucket does not use up the others.
  const ownPeek = rateLimitPeek(`sarvam:${ownKey}`, SARVAM_LIMIT);
  if (!ownPeek.allowed) return limited(ownPeek.retryAfterSec, SARVAM_LIMIT.limit);
  if (chargeIp) {
    // Guest accounts are one tap to create, so every account is also counted against its IP.
    const ipPeek = rateLimitPeek(ipKey, SARVAM_IP_LIMIT);
    if (!ipPeek.allowed) return limited(ipPeek.retryAfterSec, SARVAM_IP_LIMIT.limit);
  }
  if (!rateLimitPeek("sarvam:global", SARVAM_GLOBAL_LIMIT).allowed) return busy;

  rateLimit(`sarvam:${ownKey}`, SARVAM_LIMIT);
  if (chargeIp) rateLimit(ipKey, SARVAM_IP_LIMIT);
  rateLimit("sarvam:global", SARVAM_GLOBAL_LIMIT);

  return { live: true, apiKey };
}

/** fetch with a hard timeout, so a slow upstream can never hang a route. Throws on timeout/network error. */
export function sarvamFetch(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  return fetch(`${SARVAM_BASE_URL}${path}`, { ...init, signal: AbortSignal.timeout(timeoutMs) });
}

/** Short, user-safe explanation of an upstream failure. Raw upstream bodies stay in the server log. */
export async function upstreamFailureReason(product: string, res: Response): Promise<string> {
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    detail = "";
  }
  console.warn(`[sarvam] ${product} HTTP ${res.status}: ${detail}`);
  if (res.status === 401 || res.status === 403) return `${product} rejected the server's API key. Showing a preview instead.`;
  if (res.status === 429) return `${product} is rate-limited or out of credits. Showing a preview instead.`;
  return `${product} is unavailable right now (HTTP ${res.status}). Showing a preview instead.`;
}

export function thrownFailureReason(product: string, err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  console.warn(`[sarvam] ${product} call failed:`, err instanceof Error ? err.message : err);
  if (name === "TimeoutError" || name === "AbortError") return `${product} timed out. Showing a preview instead.`;
  return `${product} could not be reached. Showing a preview instead.`;
}

/** Client-input errors (missing text, oversized file). These are not upstream failures, so they keep 4xx. */
export function badRequest(message: string, status = 400): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

// Simple bounded in-memory cache to protect API credits on repeated TTS/Translate calls
export class BoundedCache<V> {
  private map = new Map<string, V>();
  constructor(private maxSize = 120) {}

  get(key: string): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }
}
