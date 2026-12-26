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
    | "onboardingComplete"
  >
>;

export interface WorkoutSession {
  id: string;
  userId: string;
  exercise: string;
  reps: number;
  avgKneeAngle: number | null;
  avgBackAngle: number | null;
  formScore: number | null;
  swappedExercise: string | null;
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

export type NewWorkoutSession = Omit<WorkoutSession, "id" | "userId" | "createdAt">;
export type NewPrismEvent = Omit<PrismEvent, "id" | "userId" | "createdAt">;
export type NewDocumentScan = Omit<DocumentScan, "id" | "userId" | "createdAt">;
export type NewVoiceLog = Omit<VoiceLog, "id" | "userId" | "createdAt">;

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
