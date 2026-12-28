import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser, stepUpExpiry } from "@/lib/auth";
import { TARGET_REPS_RANGE, TARGET_SETS_RANGE } from "@/lib/dailyTarget";
import { isSupportedLanguage, SUPPORTED_LANGUAGE_CODES } from "@/lib/languages";
import { DB_WRITE_LIMIT, rateLimit } from "@/lib/rateLimit";
import {
  COACHING_TONES,
  DIET_PREFERENCES,
  EXPERIENCE_LEVELS,
  FITNESS_GOALS,
  WORKOUT_SETTINGS,
  type ProfilePatch,
  type RecordMode,
  type UserProfile,
} from "@/lib/types";

// Small shared helpers for the non-Sarvam API routes (auth, profile, CRUD).

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export function jsonError(status: number, message: string, code?: string): NextResponse {
  return NextResponse.json({ error: message, ...(code ? { code } : {}) }, { status });
}

/** Runs a handler; turns HttpError into its status and anything else into a generic 500 (details stay in logs). */
export async function handle(fn: () => Promise<NextResponse>): Promise<NextResponse> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof HttpError) return jsonError(err.status, err.message, err.code);
    console.error("[api] unhandled error:", err);
    return jsonError(500, "Something went wrong. Please try again.");
  }
}

export async function requireUser(req: NextRequest): Promise<UserProfile> {
  const user = await getCurrentUser(req);
  if (!user) throw new HttpError(401, "Please sign in first.");
  return user;
}

export async function requireAdmin(req: NextRequest): Promise<UserProfile> {
  const user = await requireUser(req);
  if (!user.isAdmin) throw new HttpError(403, "Admin access required.");
  return user;
}

/** An admin who also confirmed their password in the last 15 minutes. `until` is when that ends. */
export async function requireStepUp(req: NextRequest): Promise<{ admin: UserProfile; until: string }> {
  const admin = await requireAdmin(req);
  const until = await stepUpExpiry(req);
  // 403, not 401: the session is fine, so the browser must not be signed out.
  if (!until) throw new HttpError(403, "Confirm your password to open diagnostics.", "stepup_required");
  return { admin, until };
}

function firstHeaderValue(value: string | null): string {
  return (value ?? "").split(",")[0].trim().toLowerCase();
}

/**
 * CSRF guard for state-changing requests (POST / PATCH / PUT / DELETE). Throws HttpError(403) when the
 * request was sent by another site.
 *
 * - `Sec-Fetch-Site`, when the browser sends it, must be `same-origin` or `none` (typed URL / bookmark).
 * - `Origin`, when present, must have the same host as this server (`x-forwarded-host` or `Host`).
 * - A request with neither header is allowed: browsers always send `Origin` on cross-site mutating
 *   requests, so only non-browser clients (curl, server tests) arrive without both.
 */
export function assertSameOrigin(req: NextRequest): void {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return;

  const forbidden = () => new HttpError(403, "Cross-site request blocked.");

  const fetchSite = req.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") throw forbidden();

  const origin = req.headers.get("origin")?.trim();
  if (!origin) return;

  let originHost = "";
  try {
    originHost = new URL(origin).host.toLowerCase(); // "null" and other opaque origins throw here
  } catch {
    throw forbidden();
  }
  const allowed = [firstHeaderValue(req.headers.get("x-forwarded-host")), firstHeaderValue(req.headers.get("host"))].filter(
    Boolean
  );
  if (!originHost || !allowed.includes(originHost)) throw forbidden();
}

/** Throws HttpError(429) when this user has made too many database writes recently. */
export function assertWriteAllowed(userId: string): void {
  const result = rateLimit(`dbwrite:${userId}`, DB_WRITE_LIMIT);
  if (!result.allowed) {
    throw new HttpError(429, "You are saving too quickly. Please wait a few minutes and try again.");
  }
}

/**
 * Parses a JSON object body with a hard size cap.
 * Also enforces the same-origin rule and `Content-Type: application/json`, so a cross-site
 * HTML form (which can only send form or text/plain bodies) can never reach a JSON handler.
 */
export async function readJsonBody(req: NextRequest, maxBytes = 16 * 1024): Promise<Record<string, unknown>> {
  assertSameOrigin(req);

  const contentType = (req.headers.get("content-type") ?? "").trim().toLowerCase();
  if (!contentType.startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json.");
  }

  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, "Request body is too large.");

  const raw = await req.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) throw new HttpError(413, "Request body is too large.");

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(400, "Request body must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpError(400, "Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_RE.test(value);
}

/** Trimmed non-empty string within maxLength, else null. */
export function asString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= maxLength ? trimmed : null;
}

/** Finite number within [min, max], else null. */
export function asNumber(value: unknown, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

export function asStringArray(value: unknown, maxItems: number, maxLength: number): string[] | null {
  if (!Array.isArray(value) || value.length > maxItems) return null;
  const out: string[] = [];
  for (const item of value) {
    const s = asString(item, maxLength);
    if (s === null) return null;
    out.push(s);
  }
  return out;
}

export function asMode(value: unknown): RecordMode {
  return value === "live" ? "live" : "preview";
}

export function asLanguage(value: unknown, fallback = "hi-IN"): string {
  return typeof value === "string" && isSupportedLanguage(value) ? value : fallback;
}

export function parseLimit(req: NextRequest, fallback = 50): number {
  const raw = Number(req.nextUrl.searchParams.get("limit"));
  return Number.isFinite(raw) && raw >= 1 ? Math.min(200, Math.floor(raw)) : fallback;
}

// ---------------------------------------------------------------------------
// Profile PATCH validation
// ---------------------------------------------------------------------------

function oneOf(value: unknown, allowed: readonly string[]): string | null {
  return typeof value === "string" && allowed.includes(value) ? value : null;
}

function optionalInt(value: unknown, min: number, max: number, label: string, unit = ""): number | null {
  if (value === null) return null; // explicit null clears the field
  const n = asNumber(value, min, max);
  if (n === null) throw new HttpError(400, `Your ${label} must be between ${min} and ${max}${unit}.`);
  return Math.round(n);
}

/** Validates only the fields present in the body. Throws HttpError(400) naming the first bad field. */
export function parseProfilePatch(body: Record<string, unknown>): ProfilePatch {
  const patch: ProfilePatch = {};

  if (body.fullName !== undefined) {
    const v = asString(body.fullName, 80);
    if (!v) throw new HttpError(400, "fullName must be 1-80 characters.");
    patch.fullName = v;
  }
  if (body.preferredLanguage !== undefined) {
    if (typeof body.preferredLanguage !== "string" || !isSupportedLanguage(body.preferredLanguage)) {
      throw new HttpError(400, `preferredLanguage must be one of the ${SUPPORTED_LANGUAGE_CODES.length} supported language codes (e.g. hi-IN).`);
    }
    patch.preferredLanguage = body.preferredLanguage;
  }

  const enums: [keyof ProfilePatch & string, readonly string[]][] = [
    ["coachingTone", COACHING_TONES],
    ["workoutSetting", WORKOUT_SETTINGS],
    ["fitnessGoal", FITNESS_GOALS],
    ["experienceLevel", EXPERIENCE_LEVELS],
    ["dietPreference", DIET_PREFERENCES],
  ];
  const target = patch as Record<string, unknown>;
  for (const [field, allowed] of enums) {
    if (body[field] === undefined) continue;
    const v = oneOf(body[field], allowed);
    if (!v) throw new HttpError(400, `${field} must be one of: ${allowed.join(", ")}.`);
    target[field] = v;
  }

  if (body.age !== undefined) patch.age = optionalInt(body.age, 5, 120, "age");
  if (body.heightCm !== undefined) patch.heightCm = optionalInt(body.heightCm, 50, 260, "height", " cm");
  if (body.weightKg !== undefined) patch.weightKg = optionalInt(body.weightKg, 20, 400, "weight", " kg");

  if (body.dailyTargetSets !== undefined) {
    patch.dailyTargetSets = optionalInt(body.dailyTargetSets, TARGET_SETS_RANGE.min, TARGET_SETS_RANGE.max, "daily sets");
  }
  if (body.dailyTargetReps !== undefined) {
    patch.dailyTargetReps = optionalInt(body.dailyTargetReps, TARGET_REPS_RANGE.min, TARGET_REPS_RANGE.max, "daily reps");
  }

  if (body.injuryFlags !== undefined) {
    const v = asStringArray(body.injuryFlags, 12, 60);
    if (!v) throw new HttpError(400, "injuryFlags must be an array of up to 12 short strings.");
    patch.injuryFlags = v;
  }
  if (body.addInjuryFlag !== undefined) {
    const v = asString(body.addInjuryFlag, 60);
    if (!v || patch.injuryFlags) throw new HttpError(400, "addInjuryFlag must be one short string, sent without injuryFlags.");
    patch.addInjuryFlag = v;
  }
  if (body.activePhysioNote !== undefined) {
    if (typeof body.activePhysioNote !== "string" || body.activePhysioNote.length > 2000) {
      throw new HttpError(400, "activePhysioNote must be a string of at most 2000 characters.");
    }
    patch.activePhysioNote = body.activePhysioNote.trim();
  }
  if (body.onboardingComplete !== undefined) {
    if (typeof body.onboardingComplete !== "boolean") {
      throw new HttpError(400, "onboardingComplete must be true or false.");
    }
    patch.onboardingComplete = body.onboardingComplete;
  }

  return patch;
}
