// Typed browser-side client for every MudraCoach API route.
//
// Rules this file keeps:
// - No function here ever throws: network errors, non-JSON bodies and 4xx/5xx all come back as
//   `{ ok: false, status, error }`.
// - Every field read from a response is checked and defaulted, so a missing field cannot crash the UI.
// - There is no API-key parameter anywhere. The Sarvam key lives only on the server.
// - Only *types* are imported from server-side modules.

import { normalizeInsights, type ReportInsights } from "@/lib/labInsights";
import type { OutdoorNow } from "@/lib/outdoor";
import { cleanLines, type Lines, type SetSummaryInput } from "@/lib/coachLines";
import type { ExerciseName } from "@/lib/pose/rules";
import type { ExerciseGuide, ExerciseMuscle } from "@/lib/wger";
import type { Band, FoodAnswer, FoodNutrient, FoodProduct, NutrientKey } from "@/lib/openFoodFacts";
import type {
  AuthSessionView,
  DocumentScan,
  PrismEvent,
  ProfilePatch,
  RecordMode,
  SessionStats,
  UserProfile,
  UserQuota,
  VoiceLog,
  WorkoutSession,
} from "@/lib/types";

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface ApiFailure {
  ok: false;
  /** HTTP status, or 0 when the request never reached the server. */
  status: number;
  error: string;
  /** A short machine-readable reason, when the server gives one. */
  code?: string;
}

export type ApiResult<T> = { ok: true; status: number; data: T } | ApiFailure;

/** A parsed `/api/sarvam/*` envelope. `latencyMs` is null when the server did not report one. */
export interface SarvamSuccess<T> {
  ok: true;
  mode: RecordMode;
  /** Why this is a preview (or extra context on a live result). Null when the server gave none. */
  reason: string | null;
  data: T;
  latencyMs: number | null;
}

export type SarvamResult<T> = SarvamSuccess<T> | ApiFailure;

// ---------------------------------------------------------------------------
// Low-level helpers
// ---------------------------------------------------------------------------

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function bool(value: unknown): boolean {
  return value === true;
}

function strArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

function mode(value: unknown): RecordMode {
  return value === "live" ? "live" : "preview";
}

/** Trims and cuts to the server's length cap (the server rejects over-length strings instead of truncating). */
export function clip(value: string, max: number): string {
  return value.trim().slice(0, max);
}

// A 401 from any route other than sign-in, sign-up, sign-out and /me means the session cookie is missing, expired or revoked.
// (Sign-in itself answers 401 for a wrong password, which is not a lost session.)
type UnauthorizedListener = () => void;
const unauthorizedListeners = new Set<UnauthorizedListener>();

/** Calls `listener` whenever a signed-in request is rejected with 401. Returns the unsubscribe function. */
export function onUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

async function request(path: string, init?: RequestInit): Promise<ApiResult<unknown>> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", cache: "no-store", ...init });
  } catch {
    return { ok: false, status: 0, error: "Could not reach the server. Check your connection and try again." };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (res.status === 401 && (!path.startsWith("/api/auth/") || path === "/api/auth/sessions")) {
    unauthorizedListeners.forEach((listener) => listener());
  }

  if (!res.ok) {
    const message = isRecord(body) && typeof body.error === "string" && body.error ? body.error : `Request failed (HTTP ${res.status}).`;
    const code = isRecord(body) && typeof body.code === "string" ? body.code : undefined;
    return { ok: false, status: res.status, error: message, ...(code ? { code } : {}) };
  }
  return { ok: true, status: res.status, data: body };
}

function jsonInit(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

function malformed(status: number): ApiFailure {
  return { ok: false, status, error: "The server sent an unexpected response." };
}

// ---------------------------------------------------------------------------
// Row normalizers (CRUD routes)
// ---------------------------------------------------------------------------

function toUser(raw: unknown): UserProfile | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  return {
    id: raw.id,
    email: strOrNull(raw.email),
    fullName: str(raw.fullName, "Athlete"),
    isGuest: bool(raw.isGuest),
    isAdmin: bool(raw.isAdmin),
    preferredLanguage: str(raw.preferredLanguage, "hi-IN"),
    coachingTone: str(raw.coachingTone),
    workoutSetting: str(raw.workoutSetting),
    fitnessGoal: str(raw.fitnessGoal),
    experienceLevel: str(raw.experienceLevel),
    dietPreference: str(raw.dietPreference),
    age: num(raw.age),
    heightCm: num(raw.heightCm),
    weightKg: num(raw.weightKg),
    injuryFlags: strArray(raw.injuryFlags),
    activePhysioNote: str(raw.activePhysioNote),
    physioNoteUnreadable: bool(raw.physioNoteUnreadable),
    dailyTargetSets: num(raw.dailyTargetSets),
    dailyTargetReps: num(raw.dailyTargetReps),
    onboardingComplete: bool(raw.onboardingComplete),
    createdAt: str(raw.createdAt),
    updatedAt: str(raw.updatedAt),
  };
}

function toSession(raw: unknown): WorkoutSession | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    userId: str(raw.userId),
    exercise: str(raw.exercise),
    reps: num(raw.reps) ?? 0,
    avgKneeAngle: num(raw.avgKneeAngle),
    avgBackAngle: num(raw.avgBackAngle),
    formScore: num(raw.formScore),
    swappedExercise: strOrNull(raw.swappedExercise),
    source: raw.source === "manual" ? "manual" : "camera",
    languageCode: str(raw.languageCode, "hi-IN"),
    mode: mode(raw.mode),
    createdAt: str(raw.createdAt),
  };
}

function toProbabilities(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!isRecord(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const p = num(value);
    if (p !== null) out[key] = p;
  }
  return out;
}

function toPrismEvent(raw: unknown): PrismEvent | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    userId: str(raw.userId),
    sessionId: strOrNull(raw.sessionId),
    exercise: str(raw.exercise),
    kneeAngle: num(raw.kneeAngle),
    backAngle: num(raw.backAngle),
    injuryRisk: num(raw.injuryRisk) ?? 0,
    formScore: num(raw.formScore) ?? 0,
    recommendedAction: str(raw.recommendedAction),
    actionProbabilities: toProbabilities(raw.actionProbabilities),
    latencyMs: num(raw.latencyMs),
    mode: mode(raw.mode),
    createdAt: str(raw.createdAt),
  };
}

function toScan(raw: unknown): DocumentScan | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    userId: str(raw.userId),
    docType: str(raw.docType),
    title: str(raw.title),
    extractedText: str(raw.extractedText),
    textUnreadable: bool(raw.textUnreadable),
    redFlags: strArray(raw.redFlags),
    guidance: strArray(raw.guidance),
    insights: scanInsights(raw.insights),
    languageCode: str(raw.languageCode, "hi-IN"),
    mode: mode(raw.mode),
    createdAt: str(raw.createdAt),
  };
}

function scanInsights(raw: unknown): ReportInsights | null {
  if (!isRecord(raw)) return null;
  const insights = normalizeInsights(raw);
  return insights.results.length > 0 ? insights : null;
}

function toLog(raw: unknown): VoiceLog | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  return {
    id: raw.id,
    userId: str(raw.userId),
    logType: str(raw.logType),
    rawTranscript: strOrNull(raw.rawTranscript),
    cleanText: str(raw.cleanText),
    coachReply: strOrNull(raw.coachReply),
    languageCode: str(raw.languageCode, "hi-IN"),
    mode: mode(raw.mode),
    createdAt: str(raw.createdAt),
  };
}

function list<T>(raw: unknown, map: (item: unknown) => T | null): T[] {
  if (!Array.isArray(raw)) return [];
  const out: T[] = [];
  for (const item of raw) {
    const mapped = map(item);
    if (mapped) out.push(mapped);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export interface SignUpInput {
  email: string;
  /** At least 8 characters, not counting spaces at the ends. */
  password: string;
  fullName: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

function toQuota(value: unknown): UserQuota | null {
  if (!isRecord(value)) return null;
  const usedToday = num(value.usedToday);
  const limitToday = num(value.limitToday);
  const usedLifetime = num(value.usedLifetime);
  if (usedToday === null || limitToday === null || usedLifetime === null) return null;
  const limitLifetime = value.limitLifetime === null ? null : num(value.limitLifetime);
  return {
    usedToday,
    limitToday,
    usedLifetime,
    limitLifetime,
    resetsAt: "00:00 IST",
  };
}

/** GET /api/auth/me -> the signed-in user & quota, or null when signed out. */
export async function getMe(): Promise<ApiResult<{ user: UserProfile | null; quota: UserQuota | null }>> {
  const res = await request("/api/auth/me");
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  return {
    ok: true,
    status: res.status,
    data: { user: toUser(body.user), quota: toQuota(body.quota) },
  };
}

/** POST /api/outdoor — opt-in air quality & heat check (Open-Meteo, 0 Sarvam credits). */
export async function getOutdoorNow(lat: number, lon: number): Promise<ApiResult<{ outdoor: OutdoorNow | null }>> {
  // Rounded to about 11 km here, so the exact position never leaves the browser.
  const round = (n: number) => Math.round(n * 10) / 10;
  const res = await request("/api/outdoor", jsonInit("POST", { lat: round(lat), lon: round(lon) }));
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  return { ok: true, status: res.status, data: { outdoor: (body.outdoor as OutdoorNow | null) ?? null } };
}

const NUTRIENT_KEYS: NutrientKey[] = ["sugars", "saturatedFat", "salt", "fibre", "protein"];

function toFoodProduct(raw: unknown): FoodProduct | null {
  if (!isRecord(raw)) return null;
  const code = str(raw.code);
  const name = str(raw.name).trim();
  if (!/^\d{8,14}$/.test(code) || !name) return null;
  const given = Array.isArray(raw.nutrients) ? raw.nutrients.filter(isRecord) : [];
  const nutrients: FoodNutrient[] = NUTRIENT_KEYS.map((key) => {
    const n = given.find((entry) => entry.key === key);
    const per100 = num(n?.per100);
    const band = n?.band === "low" || n?.band === "medium" || n?.band === "high" ? (n.band as Band) : null;
    const usable = per100 !== null && per100 >= 0 && per100 <= 100;
    return { key, per100: usable ? per100 : null, band: usable ? band : null };
  });
  const grade = str(raw.grade);
  const nova = num(raw.nova);
  const kcal = num(raw.kcal);
  return {
    code,
    name: name.slice(0, 80),
    brand: strOrNull(raw.brand)?.slice(0, 40) || null,
    quantity: strOrNull(raw.quantity)?.slice(0, 30) || null,
    grade: /^[a-e]$/.test(grade) ? (grade as FoodProduct["grade"]) : null,
    nova: nova === 1 || nova === 2 || nova === 3 || nova === 4 ? nova : null,
    isDrink: bool(raw.isDrink),
    kcal: kcal !== null && kcal >= 0 && kcal <= 900 ? kcal : null,
    nutrients,
    // The link is built here from the checked barcode, never taken from the answer.
    url: `https://world.openfoodfacts.org/product/${code}`,
  };
}

const WGER_MUSCLE_IMAGE = /^https:\/\/wger\.de\/static\/images\/muscles\/(main|secondary)\/muscle-\d{1,3}\.[0-9a-f]{6,40}\.svg$/;
const WGER_PAGE = /^https:\/\/wger\.de\/en\/exercise\/\d{1,6}\/view\/$/;

function toMuscles(raw: unknown): ExerciseMuscle[] {
  return (Array.isArray(raw) ? raw : [])
    .filter(isRecord)
    .map((m) => ({ name: str(m.name).trim().slice(0, 40), front: bool(m.front), image: str(m.image) }))
    .filter((m) => m.name && WGER_MUSCLE_IMAGE.test(m.image))
    .slice(0, 12);
}

function toExerciseGuide(raw: unknown): ExerciseGuide | null {
  if (!isRecord(raw)) return null;
  const steps = strArray(raw.steps).map((s) => s.trim().slice(0, 500)).filter(Boolean).slice(0, 12);
  const url = str(raw.url);
  const name = str(raw.name).trim().slice(0, 40);
  if (!name || steps.length === 0 || !WGER_PAGE.test(url)) return null;
  return {
    name,
    title: str(raw.title).trim().slice(0, 60) || name,
    intro: str(raw.intro).trim().slice(0, 400),
    steps,
    main: toMuscles(raw.main),
    also: toMuscles(raw.also),
    licence: str(raw.licence).trim().slice(0, 20) || "an open licence",
    licenceUrl: /^https:\/\/creativecommons\.org\/[a-z0-9./-]{1,60}$/i.test(str(raw.licenceUrl)) ? str(raw.licenceUrl) : null,
    author: strOrNull(raw.author)?.trim().slice(0, 60) || null,
    url,
  };
}

/** POST /api/exercise — steps and muscles for a pinned exercise (wger, 0 Sarvam credits). */
export async function getExerciseGuide(name: string): Promise<ApiResult<{ exercise: ExerciseGuide | null }>> {
  const res = await request("/api/exercise", jsonInit("POST", { name }));
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  return { ok: true, status: res.status, data: { exercise: toExerciseGuide(body.exercise) } };
}

/** POST /api/food — products for a name or a barcode (Open Food Facts, 0 Sarvam credits). */
export async function findFood(by: { query: string } | { code: string }): Promise<ApiResult<FoodAnswer>> {
  const res = await request("/api/food", jsonInit("POST", by));
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  const status = body.status === "ok" || body.status === "busy" ? body.status : "unavailable";
  const products = (Array.isArray(body.products) ? body.products : [])
    .map(toFoodProduct)
    .filter((p): p is FoodProduct => p !== null)
    .slice(0, 3);
  return { ok: true, status: res.status, data: { status, products: status === "ok" ? products : [] } };
}

async function userResponse<Extra extends object>(
  res: ApiResult<unknown>,
  extra: (body: Json) => Extra
): Promise<ApiResult<{ user: UserProfile } & Extra>> {
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  const user = toUser(body.user);
  if (!user) return malformed(res.status);
  return { ok: true, status: res.status, data: { user, ...extra(body) } };
}

/** POST /api/auth/signup. A current guest account is upgraded in place and keeps its data. */
export async function signUp(input: SignUpInput): Promise<ApiResult<{ user: UserProfile; upgradedFromGuest: boolean }>> {
  const res = await request(
    "/api/auth/signup",
    jsonInit("POST", { email: input.email.trim(), password: input.password, fullName: clip(input.fullName, 80) })
  );
  return userResponse(res, (body) => ({ upgradedFromGuest: bool(body.upgradedFromGuest) }));
}

/** POST /api/auth/signin */
export async function signIn(input: SignInInput): Promise<ApiResult<{ user: UserProfile }>> {
  const res = await request("/api/auth/signin", jsonInit("POST", { email: input.email.trim(), password: input.password }));
  return userResponse(res, () => ({}));
}

/** POST /api/auth/guest (no body). `reused` is true when an existing session was kept. */
export async function continueAsGuest(): Promise<ApiResult<{ user: UserProfile; reused: boolean }>> {
  const res = await request("/api/auth/guest", { method: "POST" });
  return userResponse(res, (body) => ({ reused: bool(body.reused) }));
}

/** POST /api/auth/signout */
export async function signOut(): Promise<ApiResult<{ ok: boolean }>> {
  const res = await request("/api/auth/signout", { method: "POST" });
  if (!res.ok) return res;
  return { ok: true, status: res.status, data: { ok: true } };
}

/** GET /api/auth/sessions -> this user's signed-in devices, the current one first. */
export async function listDevices(): Promise<ApiResult<{ sessions: AuthSessionView[] }>> {
  const res = await request("/api/auth/sessions");
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  const sessions = list(body.sessions, (raw): AuthSessionView | null =>
    isRecord(raw) && typeof raw.id === "string"
      ? {
          id: raw.id,
          device: strOrNull(raw.device),
          ipHint: strOrNull(raw.ipHint),
          createdAt: str(raw.createdAt),
          lastSeenAt: strOrNull(raw.lastSeenAt),
          isCurrent: bool(raw.isCurrent),
        }
      : null
  );
  return { ok: true, status: res.status, data: { sessions } };
}

/** DELETE /api/auth/sessions: signs out one other device, or all of them. */
export async function endDevices(which: { id: string } | { others: true }): Promise<ApiResult<{ ended: number }>> {
  const res = await request("/api/auth/sessions", jsonInit("DELETE", which));
  if (!res.ok) return res;
  return { ok: true, status: res.status, data: { ended: isRecord(res.data) ? num(res.data.ended) ?? 0 : 0 } };
}

/** POST /api/admin/verify: confirms the admin's password for 15 minutes. */
export async function confirmAdmin(password: string): Promise<ApiResult<unknown>> {
  return request("/api/admin/verify", jsonInit("POST", { password }));
}

/** POST /api/admin/probe: allowed and recorded before each live check. */
export async function startProbe(product: string): Promise<ApiResult<unknown>> {
  return request("/api/admin/probe", jsonInit("POST", { product }));
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

/** GET /api/profile (401 when signed out). */
export async function getProfile(): Promise<ApiResult<{ user: UserProfile }>> {
  return userResponse(await request("/api/profile"), () => ({}));
}

/** Applies the server's length caps so a long value is cut instead of rejected. */
function sanitizeProfilePatch(patch: ProfilePatch): ProfilePatch {
  const out: ProfilePatch = { ...patch };
  if (typeof out.fullName === "string") out.fullName = clip(out.fullName, 80);
  if (Array.isArray(out.injuryFlags)) {
    out.injuryFlags = out.injuryFlags
      .map((flag) => clip(flag, 60))
      .filter((flag) => flag.length > 0)
      .slice(0, 12);
  }
  if (typeof out.activePhysioNote === "string") out.activePhysioNote = clip(out.activePhysioNote, 2000);
  return out;
}

/** PATCH /api/profile with only the fields to change. */
export async function updateProfile(patch: ProfilePatch): Promise<ApiResult<{ user: UserProfile }>> {
  return userResponse(await request("/api/profile", jsonInit("PATCH", sanitizeProfilePatch(patch))), () => ({}));
}

// ---------------------------------------------------------------------------
// Workout sessions (+ nested Prism event)
// ---------------------------------------------------------------------------

export interface NewPrismEventInput {
  exercise?: string;
  kneeAngle?: number | null;
  backAngle?: number | null;
  /** 0-1 */
  injuryRisk: number;
  /** 0-1 */
  formScore: number;
  recommendedAction: string;
  actionProbabilities?: Record<string, number>;
  latencyMs?: number | null;
  mode: RecordMode;
}

export interface NewSessionInput {
  /** Chosen here so that sending the same set again cannot store it twice. */
  id: string;
  exercise: string;
  reps: number;
  avgKneeAngle?: number | null;
  avgBackAngle?: number | null;
  /** 0-100 */
  formScore?: number | null;
  swappedExercise?: string | null;
  languageCode?: string;
  mode: RecordMode;
  /** The only way a Prism event is persisted: nested in the session that it belongs to. */
  prismEvent?: NewPrismEventInput | null;
}

function inRange(value: number | null | undefined, min: number, max: number): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max ? value : null;
}

function clamp(value: number, min: number, max: number): number {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min;
}

const EMPTY_STATS: SessionStats = { totalReps: 0, totalSessions: 0, avgFormScore: null };

/** GET /api/sessions?limit= */
export async function listSessions(limit = 50): Promise<ApiResult<{ sessions: WorkoutSession[]; stats: SessionStats }>> {
  const res = await request(`/api/sessions?limit=${Math.min(200, Math.max(1, Math.floor(limit)))}`);
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  const rawStats = isRecord(body.stats) ? body.stats : {};
  return {
    ok: true,
    status: res.status,
    data: {
      sessions: list(body.sessions, toSession),
      stats: {
        totalReps: num(rawStats.totalReps) ?? EMPTY_STATS.totalReps,
        totalSessions: num(rawStats.totalSessions) ?? EMPTY_STATS.totalSessions,
        avgFormScore: num(rawStats.avgFormScore),
      },
    },
  };
}

/** POST /api/sessions. Out-of-range or unmeasured numbers are sent as null, never as a guess. */
export async function createSession(
  input: NewSessionInput
): Promise<ApiResult<{ session: WorkoutSession; prismEvent: PrismEvent | null }>> {
  const exercise = clip(input.exercise, 80);
  if (!exercise) return { ok: false, status: 400, error: "Pick an exercise before saving the session." };

  const p = input.prismEvent;
  const action = p ? clip(p.recommendedAction, 60) : "";
  const prismEvent =
    p && action
      ? {
          exercise: clip(p.exercise ?? exercise, 80) || exercise,
          kneeAngle: inRange(p.kneeAngle, 0, 360),
          backAngle: inRange(p.backAngle, 0, 360),
          injuryRisk: clamp(p.injuryRisk, 0, 1),
          formScore: clamp(p.formScore, 0, 1),
          recommendedAction: action,
          actionProbabilities: Object.fromEntries(
            Object.entries(p.actionProbabilities ?? {})
              .filter(([key, value]) => key.length <= 40 && Number.isFinite(value))
              .slice(0, 12)
              .map(([key, value]): [string, number] => [key, clamp(value, 0, 1)])
          ),
          latencyMs: inRange(p.latencyMs, 0, 600000),
          mode: p.mode,
        }
      : undefined;

  const swapped = input.swappedExercise ? clip(input.swappedExercise, 120) : "";
  const res = await request(
    "/api/sessions",
    jsonInit("POST", {
      id: input.id,
      exercise,
      reps: Math.round(clamp(input.reps, 0, 10000)),
      avgKneeAngle: inRange(input.avgKneeAngle, 0, 360),
      avgBackAngle: inRange(input.avgBackAngle, 0, 360),
      formScore: inRange(input.formScore, 0, 100),
      ...(swapped ? { swappedExercise: swapped } : {}),
      ...(input.languageCode ? { languageCode: input.languageCode } : {}),
      mode: input.mode,
      ...(prismEvent ? { prismEvent } : {}),
    })
  );
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  const session = toSession(body.session);
  if (!session) return malformed(res.status);
  return { ok: true, status: res.status, data: { session, prismEvent: toPrismEvent(body.prismEvent) } };
}

/** POST /api/sessions for sets the user types in. No camera, no AI call. All the sets are saved, or none. */
export async function createManualSets(input: {
  exercise: string;
  reps: number;
  sets: number;
}): Promise<ApiResult<{ sessions: WorkoutSession[] }>> {
  const res = await request("/api/sessions", jsonInit("POST", { ...input, source: "manual" }));
  if (!res.ok) return res;
  const sessions = list(isRecord(res.data) ? res.data.sessions : null, toSession);
  return sessions.length ? { ok: true, status: res.status, data: { sessions } } : malformed(res.status);
}

async function remove(path: string): Promise<ApiResult<{ ok: boolean }>> {
  const res = await request(path, { method: "DELETE" });
  if (!res.ok) return res;
  return { ok: true, status: res.status, data: { ok: true } };
}

/** DELETE /api/sessions/:id */
export function deleteSession(id: string): Promise<ApiResult<{ ok: boolean }>> {
  return remove(`/api/sessions/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Document scans
// ---------------------------------------------------------------------------

export interface NewScanInput {
  title: string;
  extractedText: string;
  /** Lowercase letters, digits, underscores. Defaults to "physio_note" on the server. */
  docType?: string;
  redFlags?: string[];
  guidance?: string[];
  /** A lab report's checked results and suggestions, kept so the scan can be opened again. */
  insights?: ReportInsights | null;
  languageCode?: string;
  mode: RecordMode;
}

/** GET /api/scans?limit= */
export async function listScans(limit = 50): Promise<ApiResult<{ scans: DocumentScan[] }>> {
  const res = await request(`/api/scans?limit=${Math.min(200, Math.max(1, Math.floor(limit)))}`);
  if (!res.ok) return res;
  return { ok: true, status: res.status, data: { scans: list(isRecord(res.data) ? res.data.scans : null, toScan) } };
}

function clipList(items: string[] | undefined): string[] {
  return (items ?? [])
    .map((item) => clip(item, 500))
    .filter((item) => item.length > 0)
    .slice(0, 20);
}

/** POST /api/scans. Refuses locally when there is no extracted text (the server would reject it). */
export async function createScan(input: NewScanInput): Promise<ApiResult<{ scan: DocumentScan }>> {
  const extractedText = clip(input.extractedText, 20000);
  if (!extractedText) return { ok: false, status: 400, error: "Nothing was read from this document, so there is nothing to save." };
  const docType = (input.docType ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 40);

  const res = await request(
    "/api/scans",
    jsonInit("POST", {
      title: clip(input.title, 200) || "Scanned document",
      extractedText,
      ...(docType ? { docType } : {}),
      redFlags: clipList(input.redFlags),
      guidance: clipList(input.guidance),
      ...(input.insights && input.insights.results.length > 0 ? { insights: input.insights } : {}),
      ...(input.languageCode ? { languageCode: input.languageCode } : {}),
      mode: input.mode,
    })
  );
  if (!res.ok) return res;
  const scan = toScan(isRecord(res.data) ? res.data.scan : null);
  if (!scan) return malformed(res.status);
  return { ok: true, status: res.status, data: { scan } };
}

/** DELETE /api/scans/:id */
export function deleteScan(id: string): Promise<ApiResult<{ ok: boolean }>> {
  return remove(`/api/scans/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Voice logs
// ---------------------------------------------------------------------------

export interface NewLogInput {
  cleanText: string;
  /** Lowercase letters, digits, underscores. Defaults to "dictate" on the server. */
  logType?: string;
  rawTranscript?: string | null;
  coachReply?: string | null;
  languageCode?: string;
  mode: RecordMode;
}

/** GET /api/logs?limit= */
export async function listLogs(limit = 50): Promise<ApiResult<{ logs: VoiceLog[] }>> {
  const res = await request(`/api/logs?limit=${Math.min(200, Math.max(1, Math.floor(limit)))}`);
  if (!res.ok) return res;
  return { ok: true, status: res.status, data: { logs: list(isRecord(res.data) ? res.data.logs : null, toLog) } };
}

/** POST /api/logs. Refuses locally when the text is empty (the server would reject it). */
export async function createLog(input: NewLogInput): Promise<ApiResult<{ log: VoiceLog }>> {
  const cleanText = clip(input.cleanText, 5000);
  if (!cleanText) return { ok: false, status: 400, error: "Nothing was transcribed, so there is nothing to save." };
  const logType = (input.logType ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 40);
  const rawTranscript = input.rawTranscript ? clip(input.rawTranscript, 5000) : "";
  const coachReply = input.coachReply ? clip(input.coachReply, 5000) : "";

  const res = await request(
    "/api/logs",
    jsonInit("POST", {
      cleanText,
      ...(logType ? { logType } : {}),
      ...(rawTranscript ? { rawTranscript } : {}),
      ...(coachReply ? { coachReply } : {}),
      ...(input.languageCode ? { languageCode: input.languageCode } : {}),
      mode: input.mode,
    })
  );
  if (!res.ok) return res;
  const log = toLog(isRecord(res.data) ? res.data.log : null);
  if (!log) return malformed(res.status);
  return { ok: true, status: res.status, data: { log } };
}

/** DELETE /api/logs/:id */
export function deleteLog(id: string): Promise<ApiResult<{ ok: boolean }>> {
  return remove(`/api/logs/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

export interface DbHealthStatus {
  storage: "neon" | "memory";
  connected: boolean;
  tablesReady: boolean;
  missingTables: string[];
  /** True when the server has a Sarvam key. The key itself is never sent to the browser. */
  sarvamConfigured: boolean;
}

/** GET /api/db/health */
export async function getDbHealth(): Promise<ApiResult<DbHealthStatus>> {
  const res = await request("/api/db/health");
  if (!res.ok) return res;
  const body = isRecord(res.data) ? res.data : {};
  return {
    ok: true,
    status: res.status,
    data: {
      storage: body.storage === "neon" ? "neon" : "memory",
      connected: bool(body.connected),
      tablesReady: bool(body.tablesReady),
      missingTables: strArray(body.missingTables),
      sarvamConfigured: bool(body.sarvamConfigured),
    },
  };
}

// ---------------------------------------------------------------------------
// Sarvam routes: shared envelope
// ---------------------------------------------------------------------------

/** Reads `{ mode, reason?, data, latencyMs }`. Anything that is not exactly "live" is treated as preview. */
function envelope<T>(res: ApiResult<unknown>, normalize: (data: Json) => T): SarvamResult<T> {
  if (!res.ok) return res;
  if (!isRecord(res.data)) return malformed(res.status);
  const body = res.data;
  const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.trim() : null;
  return {
    ok: true,
    mode: mode(body.mode),
    reason,
    data: normalize(isRecord(body.data) ? body.data : {}),
    latencyMs: num(body.latencyMs),
  };
}

// --- The coach's words (Sarvam 105B writes them; Groq is the backup)

/** Who wrote the coach's words. */
export type WordedBy = "sarvam" | "groq";

/** `wordedBy` sits beside `data` in the answer. Without it the words are credited to the backup, never to Sarvam. */
const wordedByOf = (res: ApiResult<unknown>): WordedBy => (res.ok && isRecord(res.data) && res.data.wordedBy === "sarvam" ? "sarvam" : "groq");

export interface SpotterLinesData {
  /** Ways to say each warning in the user's language, or null when there are none. */
  lines: Lines | null;
  /** True when saved sentences were reused at no cost. */
  cached: boolean;
  wordedBy: WordedBy;
}

export async function spotterLines(exercise: ExerciseName, languageCode: string): Promise<SarvamResult<SpotterLinesData>> {
  const res = await request("/api/spotter/lines", jsonInit("POST", { exercise, languageCode }));
  return envelope<SpotterLinesData>(res, (d) => {
    const lines = cleanLines(d.lines, exercise, languageCode);
    return { lines: Object.keys(lines).length > 0 ? lines : null, cached: bool(d.cached), wordedBy: wordedByOf(res) };
  });
}

export async function spotterSummary(input: SetSummaryInput, languageCode: string): Promise<SarvamResult<{ summary: string | null; wordedBy: WordedBy }>> {
  const res = await request("/api/spotter/summary", jsonInit("POST", { ...input, languageCode }));
  return envelope(res, (d) => ({ summary: strOrNull(d.summary), wordedBy: wordedByOf(res) }));
}

// --- 1. Sarvam 105B chat ----------------------------------------------------

export interface ChatData {
  reply: string;
  voiceCue: string;
  swappedExercise: string;
  indianNutritionSwap: string;
  /** Model id reported by Sarvam, or null in preview. */
  model: string | null;
  personalized: boolean;
}

export interface ChatRequest {
  message?: string;
  languageCode?: string;
  exercise?: string;
  poseContext?: string;
  documentContext?: string;
  /** "parents" switches to the family check-in persona. (Sent as the route's `mode` field; unrelated to live/preview.) */
  persona?: "coach" | "parents";
}

export async function sarvamChat(req: ChatRequest): Promise<SarvamResult<ChatData>> {
  const res = await request(
    "/api/sarvam/chat",
    jsonInit("POST", {
      message: clip(req.message ?? "", 2000),
      ...(req.languageCode ? { languageCode: req.languageCode } : {}),
      ...(req.exercise ? { exercise: clip(req.exercise, 80) } : {}),
      poseContext: clip(req.poseContext ?? "", 600),
      documentContext: clip(req.documentContext ?? "", 6000),
      ...(req.persona === "parents" ? { mode: "parents" } : {}),
    })
  );
  return envelope<ChatData>(res, (d) => ({
    reply: str(d.reply),
    voiceCue: str(d.voiceCue),
    swappedExercise: str(d.swappedExercise),
    indianNutritionSwap: str(d.indianNutritionSwap),
    model: strOrNull(d.model),
    personalized: bool(d.personalized),
  }));
}

// --- 2. Sarvam Prism --------------------------------------------------------

export interface PrismData {
  /** 0-1 */
  injuryRiskProb: number;
  /** 0-1 */
  formQualityScore: number;
  recommendedAction: string;
  actionProbabilities: Record<string, number>;
  /** "sarvam_prism" = real model decision. "local_rules" = the server's rule-based preview estimate. */
  source: "sarvam_prism" | "local_rules";
  personalized: boolean;
}

export interface PrismRequest {
  exercise: string;
  /** Degrees, or null when not measured. */
  kneeAngle?: number | null;
  /** Degrees, 90 = upright (server convention), or null when not measured. */
  backAngle?: number | null;
  /** 0-100, or null when not measured. */
  shoulderSymmetry?: number | null;
  userNote?: string;
  documentContext?: string;
}

export async function sarvamPrism(req: PrismRequest): Promise<SarvamResult<PrismData>> {
  const res = await request(
    "/api/sarvam/prism",
    jsonInit("POST", {
      exercise: clip(req.exercise, 80),
      kneeAngle: inRange(req.kneeAngle, 0, 360),
      backAngle: inRange(req.backAngle, 0, 360),
      shoulderSymmetry: inRange(req.shoulderSymmetry, 0, 360),
      userNote: clip(req.userNote ?? "", 600),
      documentContext: clip(req.documentContext ?? "", 2000),
    })
  );
  const check = { complete: true };
  const parsed = envelope<PrismData>(res, (d) => {
    const risk = num(d.injuryRiskProb);
    const form = num(d.formQualityScore);
    const action = str(d.recommendedAction);
    if (risk === null || form === null || !action) check.complete = false;
    return {
      injuryRiskProb: clamp(risk ?? 0, 0, 1),
      formQualityScore: clamp(form ?? 0, 0, 1),
      recommendedAction: action,
      actionProbabilities: toProbabilities(d.actionProbabilities),
      source: d.source === "sarvam_prism" ? "sarvam_prism" : "local_rules",
      personalized: bool(d.personalized),
    };
  });
  // A Prism answer with missing scores is not shown as a result: zeros would read as "0% risk".
  if (parsed.ok && !check.complete) return { ok: false, status: 502, error: "The Prism response was incomplete, so no scores are shown." };
  return parsed;
}

// --- 3. Sarvam Document AI --------------------------------------------------

/** Largest upload the document route accepts. */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export interface DocumentData {
  title: string;
  /** Empty whenever nothing was actually read. */
  extractedText: string;
  redFlags: string[];
  guidance: string[];
  /** True only when Sarvam Document AI really parsed the uploaded file. */
  parsed: boolean;
  source: "upload";
  jobId: string | null;
}

function documentEnvelope(res: ApiResult<unknown>): SarvamResult<DocumentData> {
  return envelope<DocumentData>(res, (d) => ({
    title: str(d.title, "Document"),
    extractedText: str(d.extractedText),
    redFlags: strArray(d.redFlags),
    guidance: strArray(d.guidance),
    parsed: bool(d.parsed),
    source: "upload",
    jobId: strOrNull(d.jobId),
  }));
}

/** Uploads a PDF or image (max 4 MB) to Sarvam Document AI. Can take up to about a minute. */
export async function sarvamDocumentUpload(file: File): Promise<SarvamResult<DocumentData>> {
  if (file.size > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: "File is too large. Please upload a PDF or image under 4 MB." };
  }
  const form = new FormData();
  form.append("file", file, file.name || "document");
  return documentEnvelope(await request("/api/sarvam/document", { method: "POST", body: form }));
}

/**
 * Reads the test results out of a scanned report's text and writes suggestions from them.
 * `mode: "preview"` means nothing was checked (no key, a limit, or the model failed): `data` is then empty.
 */
export async function sarvamInsights(text: string, languageCode?: string): Promise<SarvamResult<ReportInsights>> {
  const res = await request(
    "/api/sarvam/insights",
    jsonInit("POST", { text: clip(text, 20000), ...(languageCode ? { languageCode } : {}) })
  );
  return envelope<ReportInsights>(res, normalizeInsights);
}

// --- 4. Saaras speech-to-text -----------------------------------------------

export interface SttData {
  /** Empty whenever nothing was actually transcribed. */
  transcript: string;
  languageCode: string | null;
  model: string | null;
}

function audioFileName(blob: Blob, base: string): string {
  const type = blob.type.toLowerCase();
  const ext = type.includes("mp4") || type.includes("m4a") || type.includes("aac")
    ? "mp4"
    : type.includes("ogg")
    ? "ogg"
    : type.includes("wav")
    ? "wav"
    : type.includes("mpeg")
    ? "mp3"
    : "webm";
  return `${base}.${ext}`;
}

function audioTooLarge(blob: Blob): ApiFailure | null {
  if (blob.size === 0) return { ok: false, status: 400, error: "The recording was empty. Hold the mic button and speak, then try again." };
  if (blob.size > MAX_UPLOAD_BYTES) return { ok: false, status: 413, error: "Recording is too long. Please keep it under 4 MB." };
  return null;
}

export async function sarvamStt(audio: Blob, languageCode?: string): Promise<SarvamResult<SttData>> {
  const bad = audioTooLarge(audio);
  if (bad) return bad;
  const form = new FormData();
  form.append("file", audio, audioFileName(audio, "command"));
  if (languageCode) form.append("language_code", languageCode);
  return envelope<SttData>(await request("/api/sarvam/stt", { method: "POST", body: form }), (d) => ({
    transcript: str(d.transcript).trim(),
    languageCode: strOrNull(d.languageCode),
    model: strOrNull(d.model),
  }));
}

// --- 5. Bulbul text-to-speech -----------------------------------------------

export interface TtsData {
  /** Base64 audio from Bulbul, or null when none was synthesized. */
  audioBase64: string | null;
  /** True when the browser's own speech synthesis may read `text` instead. */
  browserSpeechFallback: boolean;
  text: string;
  languageCode: string;
  model: string | null;
  cached: boolean;
}

export async function sarvamTts(text: string, languageCode: string): Promise<SarvamResult<TtsData>> {
  const clipped = clip(text, 480);
  if (!clipped) return { ok: false, status: 400, error: "There is no text to speak." };
  return envelope<TtsData>(await request("/api/sarvam/tts", jsonInit("POST", { text: clipped, languageCode })), (d) => ({
    audioBase64: typeof d.audioBase64 === "string" && d.audioBase64 ? d.audioBase64 : null,
    browserSpeechFallback: bool(d.browserSpeechFallback),
    text: str(d.text, clipped),
    languageCode: str(d.languageCode, languageCode),
    model: strOrNull(d.model),
    cached: bool(d.cached),
  }));
}

// --- 6. Sarvam Dictate ------------------------------------------------------

export interface DictateData {
  /** Empty whenever nothing was actually transcribed. */
  cleanText: string;
  /** Which Sarvam product really produced the text, or null in preview. */
  engine: "dictate" | "saaras" | null;
}

export async function sarvamDictate(audio: Blob): Promise<SarvamResult<DictateData>> {
  const bad = audioTooLarge(audio);
  if (bad) return bad;
  const form = new FormData();
  form.append("file", audio, audioFileName(audio, "recovery-log"));
  return envelope<DictateData>(await request("/api/sarvam/dictate", { method: "POST", body: form }), (d) => ({
    cleanText: str(d.cleanText).trim(),
    engine: d.engine === "dictate" || d.engine === "saaras" ? d.engine : null,
  }));
}

// --- 7. Mayura translate ----------------------------------------------------

export interface TranslateData {
  /** The translation, or the original text when `translated` is false. */
  translatedText: string;
  /** True only when Mayura really translated the text. */
  translated: boolean;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  cached: boolean;
}

export interface TranslateRequest {
  text: string;
  /** One of the supported codes. Defaults to "en-IN" on the server. */
  sourceLanguageCode?: string;
  /** Defaults to "hi-IN" on the server. */
  targetLanguageCode?: string;
}

export async function sarvamTranslate(req: TranslateRequest): Promise<SarvamResult<TranslateData>> {
  const text = clip(req.text, 1000);
  if (!text) return { ok: false, status: 400, error: "There is no text to translate." };
  const res = await request(
    "/api/sarvam/translate",
    jsonInit("POST", {
      text,
      ...(req.sourceLanguageCode ? { sourceLanguageCode: req.sourceLanguageCode } : {}),
      ...(req.targetLanguageCode ? { targetLanguageCode: req.targetLanguageCode } : {}),
    })
  );
  return envelope<TranslateData>(res, (d) => ({
    translatedText: str(d.translatedText, text),
    translated: bool(d.translated),
    sourceLanguageCode: str(d.sourceLanguageCode, req.sourceLanguageCode ?? "en-IN"),
    targetLanguageCode: str(d.targetLanguageCode, req.targetLanguageCode ?? "hi-IN"),
    cached: bool(d.cached),
  }));
}
