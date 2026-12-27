import type { ReportInsights } from "./labInsights";
// Shared MudraCoach v2 types (used by the repository, API routes, and later the frontend).

/** "live" = produced by a real Sarvam API call. "preview" = local fallback, never a real model output. */
export type RecordMode = "live" | "preview";

export const COACHING_TONES = ["supportive", "tough_love", "calm", "energetic"] as const;
export const WORKOUT_SETTINGS = ["local_gym", "home_no_equipment", "home_basic_equipment", "outdoor_park"] as const;
export const FITNESS_GOALS = [
  "build_strength",
  "lose_fat",
  "improve_mobility",
  "rehab_recovery",
  "general_fitness",
] as const;
export const EXPERIENCE_LEVELS = ["beginner", "intermediate", "advanced"] as const;
export const DIET_PREFERENCES = ["veg", "non_veg", "eggetarian", "vegan", "jain"] as const;

export type CoachingTone = (typeof COACHING_TONES)[number];
export type WorkoutSetting = (typeof WORKOUT_SETTINGS)[number];
export type FitnessGoal = (typeof FITNESS_GOALS)[number];
export type ExperienceLevel = (typeof EXPERIENCE_LEVELS)[number];
export type DietPreference = (typeof DIET_PREFERENCES)[number];

/** Public user shape. Never contains the password hash. */
export interface UserProfile {
  id: string;
  email: string | null;
  fullName: string;
  isGuest: boolean;
  isAdmin?: boolean;
  preferredLanguage: string;
  coachingTone: string;
  workoutSetting: string;
  fitnessGoal: string;
  experienceLevel: string;
  dietPreference: string;
  age: number | null;
  heightCm: number | null;
  weightKg: number | null;
  injuryFlags: string[];
  activePhysioNote: string;
  /** True when a physio note is saved but could not be decrypted. It is never overwritten unless the user writes a new one. */
  physioNoteUnreadable?: boolean;
  /** The user's own daily goal. Null means the suggested one (see lib/dailyTarget.ts). */
  dailyTargetSets: number | null;
  dailyTargetReps: number | null;
  onboardingComplete: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Internal user row. Server-only: must never be serialized to a client. */
export interface UserRecord extends UserProfile {
  passwordHash: string | null;
}

export type ProfilePatch = Partial<
  Pick<
    UserProfile,
    | "fullName"
    | "preferredLanguage"
    | "coachingTone"
    | "workoutSetting"
    | "fitnessGoal"
    | "experienceLevel"
    | "dietPreference"
    | "age"
    | "heightCm"
    | "weightKg"
    | "injuryFlags"
    | "activePhysioNote"
    | "dailyTargetSets"
    | "dailyTargetReps"
    | "onboardingComplete"
  >
> & {
  /** Adds one focus area to whatever is stored, so a screen holding an older list cannot drop another one. */
  addInjuryFlag?: string;
};

/** "camera" = counted by Spotter. "manual" = typed in by the user, so it has no form score or angles. */
export type SetSource = "camera" | "manual";

export interface WorkoutSession {
  id: string;
  userId: string;
  exercise: string;
  reps: number;
  avgKneeAngle: number | null;
  avgBackAngle: number | null;
  formScore: number | null;
  swappedExercise: string | null;
  source: SetSource;
  languageCode: string;
  mode: RecordMode;
  createdAt: string;
}

export interface PrismEvent {
  id: string;
  userId: string;
  sessionId: string | null;
  exercise: string;
  kneeAngle: number | null;
  backAngle: number | null;
  injuryRisk: number;
  formScore: number;
  recommendedAction: string;
  actionProbabilities: Record<string, number>;
  latencyMs: number | null;
  mode: RecordMode;
  createdAt: string;
}

export interface DocumentScan {
  id: string;
  userId: string;
  docType: string;
  title: string;
  extractedText: string;
  /** True when the saved text could not be decrypted; `extractedText` is then empty. */
  textUnreadable?: boolean;
  redFlags: string[];
  guidance: string[];
  /** The checked results and suggestions of a lab report, so the scan can be opened again. Null for other documents and older scans. */
  insights: ReportInsights | null;
  languageCode: string;
  mode: RecordMode;
  createdAt: string;
}

export interface VoiceLog {
  id: string;
  userId: string;
  logType: string;
  rawTranscript: string | null;
  cleanText: string;
  coachReply: string | null;
  languageCode: string;
  mode: RecordMode;
  createdAt: string;
}

export interface SessionStats {
  totalReps: number;
  totalSessions: number;
  avgFormScore: number | null;
}

/** `id` is chosen by the app for a camera set, so sending the same set twice saves it once. */
export type NewWorkoutSession = Omit<WorkoutSession, "id" | "userId" | "createdAt"> & { id?: string };
export type NewPrismEvent = Omit<PrismEvent, "id" | "userId" | "createdAt">;
export type NewDocumentScan = Omit<DocumentScan, "id" | "userId" | "createdAt">;
export type NewVoiceLog = Omit<VoiceLog, "id" | "userId" | "createdAt">;

/** One signed-in device, as its owner sees it. Never carries the token or its hash. */
export interface AuthSessionView {
  id: string;
  /** For example "Chrome on Android". Null for a sign-in made before this was kept. */
  device: string | null;
  /** The first part of the address only, for example "203.0.x.x". */
  ipHint: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  isCurrent: boolean;
}

export const AUDIT_EVENTS = [
  "signup",
  "signin_failed",
  "session_revoked",
  "scan_deleted",
  "admin_stepup_ok",
  "admin_stepup_failed",
  "admin_probe",
] as const;
export type AuditEvent = (typeof AUDIT_EVENTS)[number];

export interface AuditLog {
  id: string;
  actorUserId: string | null;
  /** Masked email of the account, when it still exists. */
  actor: string | null;
  eventType: string;
  ipHint: string | null;
  detail: string | null;
  createdAt: string;
}

export interface NewAuditLog {
  actorUserId: string | null;
  eventType: AuditEvent;
  ipHint: string | null;
  /** Short and free of private content: no full email, password, note or scan text. */
  detail: string | null;
}

/** Per-account AI call allowance returned to the signed-in user (never exposes other users). */
export interface UserQuota {
  usedToday: number;
  limitToday: number;
  usedLifetime: number;
  limitLifetime: number | null;
  resetsAt: "00:00 IST";
}

/**
 * Every /api/sarvam/* route answers HTTP 200 with this envelope.
 * `latencyMs` is always the real measured server time, never an invented number.
 */
export interface SarvamEnvelope<T> {
  mode: RecordMode;
  /** Present whenever mode is "preview" (and sometimes on "live" for extra context). */
  reason?: string;
  data: T;
  latencyMs: number;
}
