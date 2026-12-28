import { NextResponse, type NextRequest } from "next/server";
import { safeExternalFetch } from "@/lib/egress";
import {
  clientIp,
  rateLimit,
  rateLimitKey,
  SARVAM_ADMIN_BURST_LIMIT,
  SARVAM_GLOBAL_LIMIT,
  SARVAM_IP_LIMIT,
  SARVAM_LIMIT,
} from "@/lib/rateLimit";
import { consumeAccountQuota } from "@/lib/usage";
import type { RecordMode, SarvamEnvelope, UserProfile } from "@/lib/types";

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
  /** Who wrote the coach's sentences in `data`. Sent only by the /api/spotter/* routes. */
  wordedBy?: "sarvam" | "groq";
}): NextResponse<SarvamEnvelope<T>> {
  const envelope: SarvamEnvelope<T> = {
    mode: args.mode,
    ...(args.reason ? { reason: args.reason } : {}),
    data: args.data,
    latencyMs: Math.max(0, Math.round(args.latencyMs)),
    ...(args.wordedBy ? { wordedBy: args.wordedBy } : {}),
  };
  return NextResponse.json(envelope, { status: 200 });
}

export type LiveGate = { live: true; apiKey: string } | { live: false; reason: string };

/**
 * Decides whether a route may spend Sarvam credits right now.
 * Enforces both 10-minute burst limits AND persistent Neon-backed daily + lifetime per-account caps.
 * Pass the verified `user` from `requireUser(req)`.
 */
export async function liveGate(req: NextRequest, user: UserProfile): Promise<LiveGate> {
  const apiKey = getSarvamKey();
  if (!apiKey) return { live: false, reason: NO_KEY_REASON };

  const limited = (retryAfterSec: number, limit: number): LiveGate => ({
    live: false,
    reason: `That was ${limit} AI calls in 10 minutes. Try again in about ${Math.ceil(retryAfterSec / 60)} min.`,
  });
  const busy: LiveGate = {
    live: false,
    reason: "The app is very busy right now. Showing a preview instead; please retry shortly.",
  };

  const isAdmin = Boolean(user.isAdmin);
  const burstLimit = isAdmin ? SARVAM_ADMIN_BURST_LIMIT : SARVAM_LIMIT;
  const ownKey = rateLimitKey(req, user.id);
  const ipKey = `sarvam:ipcap:${clientIp(req)}`;

  // Charge burst limits synchronously BEFORE any await so concurrent bursts cannot slip through.
  const ownBurst = rateLimit(`sarvam:${ownKey}`, burstLimit);
  if (!ownBurst.allowed) return limited(ownBurst.retryAfterSec, burstLimit.limit);
  if (!isAdmin) {
    const ipBurst = rateLimit(ipKey, SARVAM_IP_LIMIT);
    if (!ipBurst.allowed) return limited(ipBurst.retryAfterSec, SARVAM_IP_LIMIT.limit);
    if (!rateLimit("sarvam:global", SARVAM_GLOBAL_LIMIT).allowed) return busy;
  }

  // Persistent atomic Neon-backed daily + lifetime per-account + global daily circuit breaker
  const quota = await consumeAccountQuota(user);
  if (!quota.allowed) return { live: false, reason: quota.reason };

  return { live: true, apiKey };
}

/**
 * A Sarvam call through the outbound guard (https, listed host, no redirects) with a hard timeout, so a slow
 * upstream can never hang a route. Rejects on timeout or network error.
 */
export function sarvamFetch(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  return safeExternalFetch(`${SARVAM_BASE_URL}${path}`, init, timeoutMs);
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
  if (res.status === 401 || res.status === 403) return `${product} rejected the server's API key. Showing on-device preview.`;
  if (res.status === 402 || res.status === 429) return `${product} credits or rate limit reached. Showing on-device preview.`;
  return `${product} is unavailable right now (HTTP ${res.status}). Showing on-device preview.`;
}

export function thrownFailureReason(product: string, err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  console.warn(`[sarvam] ${product} call failed:`, err instanceof Error ? err.message : err);
  if (name === "TimeoutError" || name === "AbortError") return `${product} timed out. Showing a preview instead.`;
  return `${product} could not be reached. Showing a preview instead.`;
}

/** Validates common browser audio container headers (WebM/EBML, WAV/RIFF, OGG, MP3/ID3, MP4/M4A ftyp, FLAC). */
export function hasValidAudioMagic(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // WebM / Matroska: 1A 45 DF A3
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return true;
  // WAV / RIFF....WAVE
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x41 && bytes[10] === 0x56 && bytes[11] === 0x45
  ) return true;
  // OGG: OggS
  if (bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53) return true;
  // MP4 / M4A: ....ftyp
  if (bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return true;
  // FLAC: fLaC
  if (bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43) return true;
  // MP3: ID3 or valid MPEG/AAC-ADTS frame sync bytes (rejects UTF-16 BOM FF FE)
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) return true;
  if (
    bytes[0] === 0xff &&
    (bytes[1] === 0xfb || bytes[1] === 0xf3 || bytes[1] === 0xf2 || bytes[1] === 0xe3 || bytes[1] === 0xf1 || bytes[1] === 0xf9)
  ) return true;
  return false;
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
