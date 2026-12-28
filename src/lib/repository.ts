import { randomUUID } from "crypto";
import { decryptField, encryptField } from "@/lib/cryptoBox";
import { ensureSchema, isNeonConfigured, query } from "@/lib/db";
import { normalizeInsights, type ReportInsights } from "@/lib/labInsights";
import type {
  AuditLog,
  AuthSessionView,
  DocumentScan,
  NewAuditLog,
  NewDocumentScan,
  NewPrismEvent,
  NewVoiceLog,
  NewWorkoutSession,
  PrismEvent,
  ProfilePatch,
  RecordMode,
  SessionStats,
  UserRecord,
  VoiceLog,
  WorkoutSession,
} from "@/lib/types";

// One Repository interface, two backends:
//   - Neon (parameterized SQL) when DATABASE_URL is set
//   - a globalThis-backed in-memory store otherwise (per server instance, lost on restart)
// Every read/delete of user-owned data takes `userId` and filters on it in the query itself,
// so a caller can never reach another user's rows even with a valid record id.

export interface NewUser {
  email: string | null;
  passwordHash: string | null;
  fullName: string;
  isGuest: boolean;
}

export interface GuestUpgrade {
  email: string;
  passwordHash: string;
  fullName: string;
}

/** Where a sign-in came from, already shortened and masked (see lib/device.ts). */
export interface DeviceInfo {
  device: string | null;
  ipHint: string | null;
}

export interface Repository {
  createUser(input: NewUser): Promise<UserRecord>;
  getUserById(id: string): Promise<UserRecord | null>;
  getUserByEmail(email: string): Promise<UserRecord | null>;
  updateUser(id: string, patch: ProfilePatch): Promise<UserRecord | null>;
  /** Turns a guest into a real account in place. Returns null if the user is not a guest. */
  upgradeGuest(id: string, input: GuestUpgrade): Promise<UserRecord | null>;

  createAuthSession(userId: string, tokenHash: string, expiresAt: Date, device: DeviceInfo): Promise<void>;
  getUserByTokenHash(tokenHash: string): Promise<UserRecord | null>;
  deleteAuthSession(tokenHash: string): Promise<void>;
  /** Deletes every auth session of this user (all devices and tabs). */
  revokeAllUserSessions(userId: string): Promise<void>;
  /** This user's signed-in devices, the current one first, then the most recently used. */
  listAuthSessions(userId: string, currentTokenHash: string): Promise<AuthSessionView[]>;
  /** Ends one of this user's sessions, never the current one. */
  deleteAuthSessionById(userId: string, id: string, currentTokenHash: string): Promise<boolean>;
  /** Ends every session of this user except the current one. Returns how many. */
  deleteOtherAuthSessions(userId: string, currentTokenHash: string): Promise<number>;
  /** Records on this session that the admin confirmed their password. */
  setStepUp(tokenHash: string, stepUpHash: string, expiresAt: Date): Promise<boolean>;
  /** When the confirmation ends, or null when there is none for this session and cookie. */
  getStepUpExpiry(tokenHash: string, stepUpHash: string): Promise<string | null>;

  addAuditLog(entry: NewAuditLog): Promise<void>;
  listAuditLogs(limit?: number): Promise<AuditLog[]>;

  createWorkoutSession(userId: string, input: NewWorkoutSession): Promise<WorkoutSession>;
  /** Saves `count` identical sets together: all of them or none. */
  createWorkoutSessions(userId: string, input: NewWorkoutSession, count: number): Promise<WorkoutSession[]>;
  listWorkoutSessions(userId: string, limit?: number): Promise<WorkoutSession[]>;
  getWorkoutSession(userId: string, id: string): Promise<WorkoutSession | null>;
  deleteWorkoutSession(userId: string, id: string): Promise<boolean>;
  getSessionStats(userId: string): Promise<SessionStats>;

  createPrismEvent(userId: string, input: NewPrismEvent): Promise<PrismEvent>;
  listPrismEvents(userId: string, limit?: number): Promise<PrismEvent[]>;

  createDocumentScan(userId: string, input: NewDocumentScan): Promise<DocumentScan>;
  listDocumentScans(userId: string, limit?: number): Promise<DocumentScan[]>;
  deleteDocumentScan(userId: string, id: string): Promise<boolean>;

  createVoiceLog(userId: string, input: NewVoiceLog): Promise<VoiceLog>;
  listVoiceLogs(userId: string, limit?: number): Promise<VoiceLog[]>;
  deleteVoiceLog(userId: string, id: string): Promise<boolean>;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

function clampLimit(limit: number | undefined): number {
  if (!limit || !Number.isFinite(limit)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit)));
}

/** INT columns: pose angles and scores arrive as floats. */
function toInt(value: number | null): number | null {
  return value === null || !Number.isFinite(value) ? null : Math.round(value);
}

// Whitelisted camelCase -> column map. Column names in SQL only ever come from here.
const PROFILE_COLUMNS: Record<Exclude<keyof ProfilePatch, "addInjuryFlag">, string> = {
  fullName: "full_name",
  preferredLanguage: "preferred_language",
  coachingTone: "coaching_tone",
  workoutSetting: "workout_setting",
  fitnessGoal: "fitness_goal",
  experienceLevel: "experience_level",
  dietPreference: "diet_preference",
  age: "age",
  heightCm: "height_cm",
  weightKg: "weight_kg",
  injuryFlags: "injury_flags",
  activePhysioNote: "active_physio_note",
  dailyTargetSets: "daily_target_sets",
  dailyTargetReps: "daily_target_reps",
  onboardingComplete: "onboarding_complete",
};
const PROFILE_KEYS = Object.keys(PROFILE_COLUMNS) as (keyof typeof PROFILE_COLUMNS)[];
/** At most this many focus areas are kept, matching what the profile form may send. */
const MAX_INJURY_FLAGS = 12;

/** Thrown when a daily target cannot be kept because the database has not been upgraded yet. */
export class DailyTargetUnavailableError extends Error {}

/** Audit entries older than this are removed when the admin next opens the log. */
const AUDIT_KEEP_DAYS = 90;

/** "asha@example.com" -> "as***@example.com": enough to recognise an account, not to harvest it. */
export function maskEmail(email: string | null | undefined): string | null {
  if (!email) return null;
  // The box can hold anything, even a password typed in the wrong place, so only a real address is shown in part.
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) return "***";
  const at = email.lastIndexOf("@");
  return at < 1 ? "***" : `${email.slice(0, Math.min(2, at - 1))}***${email.slice(at)}`.slice(0, 120);
}

// ---------------------------------------------------------------------------
// Row mapping (Neon)
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;

function str(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : value == null ? fallback : String(value);
}

function strOrNull(value: unknown): string | null {
  return value == null ? null : str(value);
}

function numOrNull(value: unknown): number | null {
  if (value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const d = new Date(str(value));
  return Number.isNaN(d.getTime()) ? str(value) : d.toISOString();
}

function json(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function stringArray(value: unknown): string[] {
  const parsed = json(value);
  return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
}

function numberMap(value: unknown): Record<string, number> {
  const parsed = json(value);
  const out: Record<string, number> = {};
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
  }
  return out;
}

function mode(value: unknown): RecordMode {
  return value === "live" ? "live" : "preview";
}

function mapUser(r: Row): UserRecord {
  const note = decryptField(str(r.active_physio_note));
  return {
    id: str(r.id),
    email: strOrNull(r.email),
    passwordHash: strOrNull(r.password_hash),
    fullName: str(r.full_name),
    isGuest: r.is_guest === true,
    preferredLanguage: str(r.preferred_language, "hi-IN"),
    coachingTone: str(r.coaching_tone, "supportive"),
    workoutSetting: str(r.workout_setting, "home_no_equipment"),
    fitnessGoal: str(r.fitness_goal, "build_strength"),
    experienceLevel: str(r.experience_level, "beginner"),
    dietPreference: str(r.diet_preference, "veg"),
    age: numOrNull(r.age),
    heightCm: numOrNull(r.height_cm),
    weightKg: numOrNull(r.weight_kg),
    injuryFlags: stringArray(r.injury_flags),
    activePhysioNote: note.text,
    physioNoteUnreadable: !note.readable,
    dailyTargetSets: numOrNull(r.daily_target_sets),
    dailyTargetReps: numOrNull(r.daily_target_reps),
    onboardingComplete: r.onboarding_complete === true,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

function mapWorkout(r: Row): WorkoutSession {
  return {
    id: str(r.id),
    userId: str(r.user_id),
    exercise: str(r.exercise),
    reps: numOrNull(r.reps) ?? 0,
    avgKneeAngle: numOrNull(r.avg_knee_angle),
    avgBackAngle: numOrNull(r.avg_back_angle),
    formScore: numOrNull(r.form_score),
    swappedExercise: strOrNull(r.swapped_exercise),
    source: r.source === "manual" ? "manual" : "camera",
    languageCode: str(r.language_code, "hi-IN"),
    mode: mode(r.mode),
    createdAt: iso(r.created_at),
  };
}

function mapPrism(r: Row): PrismEvent {
  return {
    id: str(r.id),
    userId: str(r.user_id),
    sessionId: strOrNull(r.session_id),
    exercise: str(r.exercise),
    kneeAngle: numOrNull(r.knee_angle),
    backAngle: numOrNull(r.back_angle),
    injuryRisk: numOrNull(r.injury_risk) ?? 0,
    formScore: numOrNull(r.form_score) ?? 0,
    recommendedAction: str(r.recommended_action),
    actionProbabilities: numberMap(r.action_probabilities),
    latencyMs: numOrNull(r.latency_ms),
    mode: mode(r.mode),
    createdAt: iso(r.created_at),
  };
}

function mapScan(r: Row): DocumentScan {
  const extracted = decryptField(str(r.extracted_text));
  return {
    id: str(r.id),
    userId: str(r.user_id),
    docType: str(r.doc_type, "physio_note"),
    title: str(r.title),
    extractedText: extracted.text,
    textUnreadable: !extracted.readable,
    redFlags: stringArray(r.red_flags),
    guidance: stringArray(r.guidance),
    insights: storedInsights(r.insights),
    languageCode: str(r.language_code, "hi-IN"),
    mode: mode(r.mode),
    createdAt: iso(r.created_at),
  };
}

/** The saved results of a lab report, or null (no column yet, nothing saved, or nothing readable). */
function storedInsights(raw: unknown): ReportInsights | null {
  if (!raw || typeof raw !== "object") return null;
  const insights = normalizeInsights(raw);
  return insights.results.length > 0 ? insights : null;
}

// document_scans.insights was added after the first release. Until that column exists in a database,
// scans are saved without it and still open with their out-of-range results (see insightsFromRecord).
let insightsColumnMissing = false;

function isMissingColumn(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "42703";
}

function mapAuthSession(r: Row): AuthSessionView {
  return {
    id: str(r.id),
    device: strOrNull(r.user_agent),
    ipHint: strOrNull(r.ip_hint),
    createdAt: iso(r.created_at),
    lastSeenAt: r.last_seen_at == null ? null : iso(r.last_seen_at),
    isCurrent: r.is_current === true,
  };
}

function mapAudit(r: Row): AuditLog {
  return {
    id: str(r.id),
    actorUserId: strOrNull(r.actor_user_id),
    actor: maskEmail(strOrNull(r.actor_email)),
    eventType: str(r.event_type),
    ipHint: strOrNull(r.ip_hint),
    detail: strOrNull(r.detail),
    createdAt: iso(r.created_at),
  };
}

function mapLog(r: Row): VoiceLog {
  return {
    id: str(r.id),
    userId: str(r.user_id),
    logType: str(r.log_type, "dictate"),
    rawTranscript: strOrNull(r.raw_transcript),
    cleanText: str(r.clean_text),
    coachReply: strOrNull(r.coach_reply),
    languageCode: str(r.language_code, "hi-IN"),
    mode: mode(r.mode),
    createdAt: iso(r.created_at),
  };
}

// ---------------------------------------------------------------------------
// Neon backend
// ---------------------------------------------------------------------------

const neonRepository: Repository = {
  async createUser(input) {
    const rows = await query<Row>(
      `INSERT INTO users (id, email, password_hash, full_name, is_guest)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [randomUUID(), input.email, input.passwordHash, input.fullName, input.isGuest]
    );
    return mapUser(rows[0]);
  },

  async getUserById(id) {
    const rows = await query<Row>(`SELECT * FROM users WHERE id = $1 LIMIT 1`, [id]);
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async getUserByEmail(email) {
    const rows = await query<Row>(`SELECT * FROM users WHERE email = $1 LIMIT 1`, [email]);
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async updateUser(id, patch) {
    if (patch.dailyTargetSets !== undefined || patch.dailyTargetReps !== undefined) {
      if (!(await ensureSchema())) {
        // Without the new columns there is nowhere to keep a goal. The rest of the profile must still save.
        if (patch.dailyTargetSets != null || patch.dailyTargetReps != null) throw new DailyTargetUnavailableError("daily target columns are missing");
        const { dailyTargetSets, dailyTargetReps, ...rest } = patch;
        void dailyTargetSets;
        void dailyTargetReps;
        patch = rest;
      }
    }
    const sets: string[] = [];
    const params: unknown[] = [];
    for (const key of PROFILE_KEYS) {
      const value = patch[key];
      if (value === undefined) continue;
      if (key === "injuryFlags") {
        params.push(JSON.stringify(value));
        sets.push(`${PROFILE_COLUMNS[key]} = $${params.length}::jsonb`);
      } else {
        params.push(key === "activePhysioNote" ? encryptField(String(value)) : value);
        sets.push(`${PROFILE_COLUMNS[key]} = $${params.length}`);
      }
    }
    if (patch.addInjuryFlag) {
      params.push(patch.addInjuryFlag);
      const flag = `to_jsonb($${params.length}::text)`;
      // Merged by the database itself, so two taps at the same moment both count.
      sets.push(
        `injury_flags = CASE WHEN injury_flags @> ${flag} OR jsonb_array_length(injury_flags) >= ${MAX_INJURY_FLAGS} THEN injury_flags ELSE injury_flags || ${flag} END`
      );
    }
    if (sets.length === 0) return this.getUserById(id);
    params.push(id);
    const rows = await query<Row>(
      `UPDATE users SET ${sets.join(", ")}, updated_at = NOW()
       WHERE id = $${params.length}
       RETURNING *`,
      params
    );
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async upgradeGuest(id, input) {
    const rows = await query<Row>(
      `UPDATE users
       SET email = $1, password_hash = $2, full_name = $3, is_guest = FALSE, updated_at = NOW()
       WHERE id = $4 AND is_guest = TRUE
       RETURNING *`,
      [input.email, input.passwordHash, input.fullName, id]
    );
    return rows[0] ? mapUser(rows[0]) : null;
  },

  async createAuthSession(userId, tokenHash, expiresAt, device) {
    await query(`DELETE FROM auth_sessions WHERE user_id = $1 AND expires_at <= NOW()`, [userId]);
    if (await ensureSchema()) {
      await query(
        `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, user_agent, ip_hint, last_seen_at)
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [randomUUID(), userId, tokenHash, expiresAt.toISOString(), device.device, device.ipHint]
      );
      return;
    }
    await query(
      `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, $4)`,
      [randomUUID(), userId, tokenHash, expiresAt.toISOString()]
    );
  },

  async getUserByTokenHash(tokenHash) {
    const upgraded = await ensureSchema();
    const rows = await query<Row>(
      `SELECT u.*${upgraded ? ", (s.last_seen_at IS NULL OR s.last_seen_at < NOW() - INTERVAL '5 minutes') AS seen_is_old" : ""}
       FROM auth_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > NOW()
       LIMIT 1`,
      [tokenHash]
    );
    if (!rows[0]) return null;
    if (rows[0].seen_is_old === true) {
      // At most one write every five minutes per device. Failing to note the time must not fail the request.
      try {
        await query(`UPDATE auth_sessions SET last_seen_at = NOW() WHERE token_hash = $1`, [tokenHash]);
      } catch (err) {
        console.error("[auth] could not update last_seen_at:", err instanceof Error ? err.message : err);
      }
    }
    return mapUser(rows[0]);
  },

  async deleteAuthSession(tokenHash) {
    await query(`DELETE FROM auth_sessions WHERE token_hash = $1`, [tokenHash]);
  },

  async revokeAllUserSessions(userId) {
    await query(`DELETE FROM auth_sessions WHERE user_id = $1`, [userId]);
  },

  async listAuthSessions(userId, currentTokenHash) {
    const extra = (await ensureSchema()) ? "user_agent, ip_hint, last_seen_at," : "";
    const rows = await query<Row>(
      `SELECT id, created_at, ${extra} (token_hash = $2) AS is_current
       FROM auth_sessions
       WHERE user_id = $1 AND expires_at > NOW()
       ORDER BY (token_hash = $2) DESC, ${extra ? "last_seen_at DESC NULLS LAST," : ""} created_at DESC
       LIMIT 50`,
      [userId, currentTokenHash]
    );
    return rows.map(mapAuthSession);
  },

  async deleteAuthSessionById(userId, id, currentTokenHash) {
    const rows = await query<Row>(
      `DELETE FROM auth_sessions WHERE id = $1 AND user_id = $2 AND token_hash <> $3 RETURNING id`,
      [id, userId, currentTokenHash]
    );
    return rows.length > 0;
  },

  async deleteOtherAuthSessions(userId, currentTokenHash) {
    const rows = await query<Row>(`DELETE FROM auth_sessions WHERE user_id = $1 AND token_hash <> $2 RETURNING id`, [
      userId,
      currentTokenHash,
    ]);
    return rows.length;
  },

  async setStepUp(tokenHash, stepUpHash, expiresAt) {
    if (!(await ensureSchema())) return false;
    const rows = await query<Row>(
      `UPDATE auth_sessions SET stepup_hash = $2, stepup_expires_at = $3
       WHERE token_hash = $1 AND expires_at > NOW() RETURNING id`,
      [tokenHash, stepUpHash, expiresAt.toISOString()]
    );
    return rows.length > 0;
  },

  async getStepUpExpiry(tokenHash, stepUpHash) {
    // No columns means nothing was ever confirmed, so the admin page stays closed.
    if (!(await ensureSchema())) return null;
    const rows = await query<Row>(
      `SELECT stepup_expires_at FROM auth_sessions
       WHERE token_hash = $1 AND expires_at > NOW() AND stepup_hash = $2 AND stepup_expires_at > NOW()
       LIMIT 1`,
      [tokenHash, stepUpHash]
    );
    return rows[0] ? iso(rows[0].stepup_expires_at) : null;
  },

  async addAuditLog(entry) {
    if (!(await ensureSchema())) return;
    await query(`INSERT INTO audit_logs (id, actor_user_id, event_type, ip_hint, detail) VALUES ($1, $2, $3, $4, $5)`, [
      randomUUID(),
      entry.actorUserId,
      entry.eventType,
      entry.ipHint,
      entry.detail,
    ]);
  },

  async listAuditLogs(limit) {
    if (!(await ensureSchema())) return [];
    await query(`DELETE FROM audit_logs WHERE created_at < NOW() - make_interval(days => $1::int)`, [AUDIT_KEEP_DAYS]);
    const rows = await query<Row>(
      `SELECT a.*, u.email AS actor_email
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
       ORDER BY a.created_at DESC LIMIT $1`,
      [clampLimit(limit)]
    );
    return rows.map(mapAudit);
  },

  async createWorkoutSession(userId, input) {
    return (await this.createWorkoutSessions(userId, input, 1))[0];
  },

  async createWorkoutSessions(userId, input, count) {
    const upgraded = await ensureSchema();
    const rows = await query<Row>(
      `INSERT INTO workout_sessions
         (id, user_id, exercise, reps, avg_knee_angle, avg_back_angle, form_score, swapped_exercise, language_code, mode${upgraded ? ", source" : ""})
       SELECT new_id::uuid, $2::uuid, $3::text, $4::int, $5::int, $6::int, $7::int, $8::text, $9::text, $10::text${upgraded ? ", $11::text" : ""}
       FROM jsonb_array_elements_text($1::jsonb) AS new_id
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [
        JSON.stringify(Array.from({ length: count }, () => (count === 1 && input.id) || randomUUID())),
        userId,
        input.exercise,
        toInt(input.reps) ?? 0,
        toInt(input.avgKneeAngle),
        toInt(input.avgBackAngle),
        toInt(input.formScore),
        input.swappedExercise,
        input.languageCode,
        input.mode,
        ...(upgraded ? [input.source] : []),
      ]
    );
    // Before the upgrade the row has no source, so the answer still says how this set was entered.
    return rows.map((row) => ({ ...mapWorkout(row), source: input.source }));
  },

  async listWorkoutSessions(userId, limit) {
    const rows = await query<Row>(
      `SELECT * FROM workout_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, clampLimit(limit)]
    );
    return rows.map(mapWorkout);
  },

  async getWorkoutSession(userId, id) {
    const rows = await query<Row>(
      `SELECT * FROM workout_sessions WHERE id = $1 AND user_id = $2 LIMIT 1`,
      [id, userId]
    );
    return rows[0] ? mapWorkout(rows[0]) : null;
  },

  async deleteWorkoutSession(userId, id) {
    const rows = await query<Row>(
      `DELETE FROM workout_sessions WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, userId]
    );
    return rows.length > 0;
  },

  async getSessionStats(userId) {
    const rows = await query<Row>(
      `SELECT COALESCE(SUM(reps), 0)::int AS total_reps,
              COUNT(*)::int AS total_sessions,
              AVG(form_score)::float8 AS avg_form_score
       FROM workout_sessions WHERE user_id = $1`,
      [userId]
    );
    const r = rows[0] ?? {};
    const avg = numOrNull(r.avg_form_score);
    return {
      totalReps: numOrNull(r.total_reps) ?? 0,
      totalSessions: numOrNull(r.total_sessions) ?? 0,
      avgFormScore: avg === null ? null : Math.round(avg * 10) / 10,
    };
  },

  async createPrismEvent(userId, input) {
    // A prism event may only point at a workout session owned by the same user.
    const ownedSession = input.sessionId ? await this.getWorkoutSession(userId, input.sessionId) : null;
    const rows = await query<Row>(
      `INSERT INTO prism_events
         (id, user_id, session_id, exercise, knee_angle, back_angle, injury_risk, form_score,
          recommended_action, action_probabilities, latency_ms, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12)
       RETURNING *`,
      [
        randomUUID(),
        userId,
        ownedSession ? ownedSession.id : null,
        input.exercise,
        toInt(input.kneeAngle),
        toInt(input.backAngle),
        input.injuryRisk,
        input.formScore,
        input.recommendedAction,
        JSON.stringify(input.actionProbabilities),
        toInt(input.latencyMs),
        input.mode,
      ]
    );
    return mapPrism(rows[0]);
  },

  async listPrismEvents(userId, limit) {
    const rows = await query<Row>(
      `SELECT * FROM prism_events WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, clampLimit(limit)]
    );
    return rows.map(mapPrism);
  },

  async createDocumentScan(userId, input) {
    const values = [
      randomUUID(),
      userId,
      input.docType,
      input.title,
      encryptField(input.extractedText),
      JSON.stringify(input.redFlags),
      JSON.stringify(input.guidance),
      input.languageCode,
      input.mode,
    ];
    if (input.insights && !insightsColumnMissing) {
      try {
        const rows = await query<Row>(
          `INSERT INTO document_scans
             (id, user_id, doc_type, title, extracted_text, red_flags, guidance, language_code, mode, insights)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9, $10::jsonb)
           RETURNING *`,
          [...values, JSON.stringify(input.insights)]
        );
        return mapScan(rows[0]);
      } catch (err) {
        if (!isMissingColumn(err)) throw err;
        insightsColumnMissing = true;
      }
    }
    const rows = await query<Row>(
      `INSERT INTO document_scans
         (id, user_id, doc_type, title, extracted_text, red_flags, guidance, language_code, mode)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, $9)
       RETURNING *`,
      values
    );
    return mapScan(rows[0]);
  },

  async listDocumentScans(userId, limit) {
    const rows = await query<Row>(
      `SELECT * FROM document_scans WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, clampLimit(limit)]
    );
    return rows.map(mapScan);
  },

  async deleteDocumentScan(userId, id) {
    const rows = await query<Row>(
      `DELETE FROM document_scans WHERE id = $1 AND user_id = $2 RETURNING id`,
      [id, userId]
    );
    return rows.length > 0;
  },

  async createVoiceLog(userId, input) {
    const rows = await query<Row>(
      `INSERT INTO voice_logs
         (id, user_id, log_type, raw_transcript, clean_text, coach_reply, language_code, mode)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        randomUUID(),
        userId,
        input.logType,
        input.rawTranscript,
        input.cleanText,
        input.coachReply,
        input.languageCode,
        input.mode,
      ]
    );
    return mapLog(rows[0]);
  },

  async listVoiceLogs(userId, limit) {
    const rows = await query<Row>(
      `SELECT * FROM voice_logs WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2`,
      [userId, clampLimit(limit)]
    );
    return rows.map(mapLog);
  },

  async deleteVoiceLog(userId, id) {
    const rows = await query<Row>(`DELETE FROM voice_logs WHERE id = $1 AND user_id = $2 RETURNING id`, [
      id,
      userId,
    ]);
    return rows.length > 0;
  },
};

// ---------------------------------------------------------------------------
// In-memory backend (no DATABASE_URL)
// ---------------------------------------------------------------------------

interface MemoryAuthSession extends DeviceInfo {
  id: string;
  userId: string;
  expiresAt: number;
  createdAt: string;
  lastSeenAt: string;
  stepUp: { hash: string; expiresAt: number } | null;
}

interface MemoryStore {
  users: Map<string, UserRecord>;
  authSessions: Map<string, MemoryAuthSession>; // keyed by token hash
  workouts: WorkoutSession[];
  prismEvents: PrismEvent[];
  scans: DocumentScan[];
  logs: VoiceLog[];
  audit: Omit<AuditLog, "actor">[];
}

const globalRef = globalThis as typeof globalThis & { __mudraMemoryStore?: MemoryStore };

function mem(): MemoryStore {
  if (!globalRef.__mudraMemoryStore) {
    globalRef.__mudraMemoryStore = {
      users: new Map(),
      authSessions: new Map(),
      workouts: [],
      prismEvents: [],
      scans: [],
      logs: [],
      audit: [],
    };
  }
  return globalRef.__mudraMemoryStore;
}

const MEMORY_MAX_ROWS = 2000; // per collection, so a long-running dev server cannot grow without bound

function pushCapped<T>(list: T[], item: T): void {
  list.unshift(item); // newest first, mirrors ORDER BY created_at DESC
  if (list.length > MEMORY_MAX_ROWS) list.length = MEMORY_MAX_ROWS;
}

function listOwned<T extends { userId: string }>(list: T[], userId: string, limit: number | undefined): T[] {
  return list
    .filter((item) => item.userId === userId)
    .slice(0, clampLimit(limit))
    .map((item) => ({ ...item }));
}

function deleteOwned<T extends { id: string; userId: string }>(list: T[], userId: string, id: string): boolean {
  const index = list.findIndex((item) => item.id === id && item.userId === userId);
  if (index === -1) return false;
  list.splice(index, 1);
  return true;
}

function cloneUser(user: UserRecord): UserRecord {
  return { ...user, injuryFlags: [...user.injuryFlags] };
}

const memoryRepository: Repository = {
  async createUser(input) {
    const now = new Date().toISOString();
    const user: UserRecord = {
      id: randomUUID(),
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isGuest: input.isGuest,
      preferredLanguage: "hi-IN",
      coachingTone: "supportive",
      workoutSetting: "home_no_equipment",
      fitnessGoal: "build_strength",
      experienceLevel: "beginner",
      dietPreference: "veg",
      age: null,
      heightCm: null,
      weightKg: null,
      injuryFlags: [],
      activePhysioNote: "",
      dailyTargetSets: null,
      dailyTargetReps: null,
      onboardingComplete: false,
      createdAt: now,
      updatedAt: now,
    };
    if (user.email) {
      for (const existing of mem().users.values()) {
        if (existing.email === user.email) {
          // Mirror the Postgres unique violation so callers handle both backends the same way.
          throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
        }
      }
    }
    mem().users.set(user.id, user);
    return cloneUser(user);
  },

  async getUserById(id) {
    const user = mem().users.get(id);
    return user ? cloneUser(user) : null;
  },

  async getUserByEmail(email) {
    for (const user of mem().users.values()) {
      if (user.email === email) return cloneUser(user);
    }
    return null;
  },

  async updateUser(id, patch) {
    const user = mem().users.get(id);
    if (!user) return null;
    const next = { ...user } as unknown as Record<string, unknown>;
    for (const key of PROFILE_KEYS) {
      const value = patch[key];
      if (value !== undefined) next[key] = value;
    }
    if (patch.addInjuryFlag && !user.injuryFlags.includes(patch.addInjuryFlag) && user.injuryFlags.length < MAX_INJURY_FLAGS) {
      next.injuryFlags = [...user.injuryFlags, patch.addInjuryFlag];
    }
    next.updatedAt = new Date().toISOString();
    const updated = next as unknown as UserRecord;
    mem().users.set(id, updated);
    return cloneUser(updated);
  },

  async upgradeGuest(id, input) {
    const user = mem().users.get(id);
    if (!user || !user.isGuest) return null;
    for (const existing of mem().users.values()) {
      if (existing.email === input.email && existing.id !== id) {
        throw Object.assign(new Error("duplicate key value violates unique constraint"), { code: "23505" });
      }
    }
    const updated: UserRecord = {
      ...user,
      email: input.email,
      passwordHash: input.passwordHash,
      fullName: input.fullName,
      isGuest: false,
      updatedAt: new Date().toISOString(),
    };
    mem().users.set(id, updated);
    return cloneUser(updated);
  },

  async createAuthSession(userId, tokenHash, expiresAt, device) {
    const sessions = mem().authSessions;
    const now = Date.now();
    for (const [hash, session] of sessions) {
      if (session.expiresAt <= now) sessions.delete(hash);
    }
    const at = new Date(now).toISOString();
    sessions.set(tokenHash, { ...device, id: randomUUID(), userId, expiresAt: expiresAt.getTime(), createdAt: at, lastSeenAt: at, stepUp: null });
  },

  async getUserByTokenHash(tokenHash) {
    const session = mem().authSessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAt <= Date.now()) {
      mem().authSessions.delete(tokenHash);
      return null;
    }
    session.lastSeenAt = new Date().toISOString();
    const user = mem().users.get(session.userId);
    return user ? cloneUser(user) : null;
  },

  async deleteAuthSession(tokenHash) {
    mem().authSessions.delete(tokenHash);
  },

  async revokeAllUserSessions(userId) {
    const sessions = mem().authSessions;
    for (const [hash, session] of sessions) {
      if (session.userId === userId) sessions.delete(hash);
    }
  },

  async listAuthSessions(userId, currentTokenHash) {
    const now = Date.now();
    return [...mem().authSessions]
      .filter(([, s]) => s.userId === userId && s.expiresAt > now)
      .map(([hash, s]) => ({
        id: s.id,
        device: s.device,
        ipHint: s.ipHint,
        createdAt: s.createdAt,
        lastSeenAt: s.lastSeenAt,
        isCurrent: hash === currentTokenHash,
      }))
      .sort((a, b) => Number(b.isCurrent) - Number(a.isCurrent) || b.lastSeenAt.localeCompare(a.lastSeenAt))
      .slice(0, 50);
  },

  async deleteAuthSessionById(userId, id, currentTokenHash) {
    for (const [hash, s] of mem().authSessions) {
      if (s.id === id && s.userId === userId && hash !== currentTokenHash) return mem().authSessions.delete(hash);
    }
    return false;
  },

  async deleteOtherAuthSessions(userId, currentTokenHash) {
    let ended = 0;
    for (const [hash, s] of mem().authSessions) {
      if (s.userId === userId && hash !== currentTokenHash && mem().authSessions.delete(hash)) ended++;
    }
    return ended;
  },

  async setStepUp(tokenHash, stepUpHash, expiresAt) {
    const session = mem().authSessions.get(tokenHash);
    if (!session || session.expiresAt <= Date.now()) return false;
    session.stepUp = { hash: stepUpHash, expiresAt: expiresAt.getTime() };
    return true;
  },

  async getStepUpExpiry(tokenHash, stepUpHash) {
    const session = mem().authSessions.get(tokenHash);
    if (!session?.stepUp || session.expiresAt <= Date.now()) return null;
    const { hash, expiresAt } = session.stepUp;
    return hash === stepUpHash && expiresAt > Date.now() ? new Date(expiresAt).toISOString() : null;
  },

  async addAuditLog(entry) {
    pushCapped(mem().audit, { ...entry, id: randomUUID(), createdAt: new Date().toISOString() });
  },

  async listAuditLogs(limit) {
    const cutoff = Date.now() - AUDIT_KEEP_DAYS * 86_400_000;
    return mem()
      .audit.filter((a) => Date.parse(a.createdAt) >= cutoff)
      .slice(0, clampLimit(limit))
      .map((a) => ({ ...a, actor: maskEmail(a.actorUserId ? mem().users.get(a.actorUserId)?.email : null) }));
  },

  async createWorkoutSessions(userId, input, count) {
    const saved: WorkoutSession[] = [];
    for (let i = 0; i < count; i++) saved.push(await this.createWorkoutSession(userId, input));
    return saved;
  },

  async createWorkoutSession(userId, input) {
    const session: WorkoutSession = {
      id: input.id ?? randomUUID(),
      userId,
      exercise: input.exercise,
      reps: toInt(input.reps) ?? 0,
      avgKneeAngle: toInt(input.avgKneeAngle),
      avgBackAngle: toInt(input.avgBackAngle),
      formScore: toInt(input.formScore),
      swappedExercise: input.swappedExercise,
      source: input.source,
      languageCode: input.languageCode,
      mode: input.mode,
      createdAt: new Date().toISOString(),
    };
    pushCapped(mem().workouts, session);
    return { ...session };
  },

  async listWorkoutSessions(userId, limit) {
    return listOwned(mem().workouts, userId, limit);
  },

  async getWorkoutSession(userId, id) {
    const found = mem().workouts.find((s) => s.id === id && s.userId === userId);
    return found ? { ...found } : null;
  },

  async deleteWorkoutSession(userId, id) {
    const deleted = deleteOwned(mem().workouts, userId, id);
    if (deleted) {
      // Mirror ON DELETE SET NULL on prism_events.session_id.
      for (const event of mem().prismEvents) {
        if (event.sessionId === id) event.sessionId = null;
      }
    }
    return deleted;
  },

  async getSessionStats(userId) {
    const own = mem().workouts.filter((s) => s.userId === userId);
    const scored = own.filter((s) => s.formScore !== null);
    const sum = scored.reduce((acc, s) => acc + (s.formScore ?? 0), 0);
    return {
      totalReps: own.reduce((acc, s) => acc + s.reps, 0),
      totalSessions: own.length,
      avgFormScore: scored.length ? Math.round((sum / scored.length) * 10) / 10 : null,
    };
  },

  async createPrismEvent(userId, input) {
    const ownedSession = input.sessionId ? await this.getWorkoutSession(userId, input.sessionId) : null;
    const event: PrismEvent = {
      id: randomUUID(),
      userId,
      sessionId: ownedSession ? ownedSession.id : null,
      exercise: input.exercise,
      kneeAngle: toInt(input.kneeAngle),
      backAngle: toInt(input.backAngle),
      injuryRisk: input.injuryRisk,
      formScore: input.formScore,
      recommendedAction: input.recommendedAction,
      actionProbabilities: { ...input.actionProbabilities },
      latencyMs: toInt(input.latencyMs),
      mode: input.mode,
      createdAt: new Date().toISOString(),
    };
    pushCapped(mem().prismEvents, event);
    return { ...event };
  },

  async listPrismEvents(userId, limit) {
    return listOwned(mem().prismEvents, userId, limit);
  },

  async createDocumentScan(userId, input) {
    const scan: DocumentScan = {
      id: randomUUID(),
      userId,
      docType: input.docType,
      title: input.title,
      extractedText: input.extractedText,
      redFlags: [...input.redFlags],
      guidance: [...input.guidance],
      insights: input.insights,
      languageCode: input.languageCode,
      mode: input.mode,
      createdAt: new Date().toISOString(),
    };
    pushCapped(mem().scans, scan);
    return { ...scan };
  },

  async listDocumentScans(userId, limit) {
    return listOwned(mem().scans, userId, limit);
  },

  async deleteDocumentScan(userId, id) {
    return deleteOwned(mem().scans, userId, id);
  },

  async createVoiceLog(userId, input) {
    const log: VoiceLog = {
      id: randomUUID(),
      userId,
      logType: input.logType,
      rawTranscript: input.rawTranscript,
      cleanText: input.cleanText,
      coachReply: input.coachReply,
      languageCode: input.languageCode,
      mode: input.mode,
      createdAt: new Date().toISOString(),
    };
    pushCapped(mem().logs, log);
    return { ...log };
  },

  async listVoiceLogs(userId, limit) {
    return listOwned(mem().logs, userId, limit);
  },

  async deleteVoiceLog(userId, id) {
    return deleteOwned(mem().logs, userId, id);
  },
};

// ---------------------------------------------------------------------------

/** Chosen per call, so setting DATABASE_URL never needs a code change. */
export function getRepository(): Repository {
  return isNeonConfigured() ? neonRepository : memoryRepository;
}

export function storageKind(): "neon" | "memory" {
  return isNeonConfigured() ? "neon" : "memory";
}

/** True for a Postgres unique-constraint violation (also thrown by the memory backend). */
export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: unknown }).code === "23505";
}
