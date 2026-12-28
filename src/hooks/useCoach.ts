"use client";

// Coach state for the whole app: the 7 Sarvam products, the Prism HUD, the 105B plan, voice cues,
// voice commands, dictated logs, document scans and saved history.
//
// Honesty rules kept here:
// - A product is marked "live" only when the server's envelope says `mode === "live"`.
// - Nothing is pre-filled: reps start at 0, and the Prism HUD, coach plan, cue and latencies stay
//   null until a real call has run.
// - Preview speech-to-text never yields a transcript, and preview results are never saved as the
//   user's own words or health data.
// - The guided demo figure is not the user: demo reps are never saved as a workout.

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "@/lib/api";
import { voiceForLanguage } from "@/lib/browserVoice";
import { clipSource, clipUrlFor, clipUrlForText, loadClips, sayRepNumber, stopRepNumber, wordingToSpeak } from "@/lib/voiceClips";
import { cleanLines, cuesFor, sharedCue, type Lines } from "@/lib/coachLines";
import { condenseDocumentText } from "@/lib/docCondense";
import { insightsFromRecord, looksLikeLabReport, outOfRange, resultLine, scanRecordFields, type ReportInsights } from "@/lib/labInsights";
import type { IndianLanguage } from "@/lib/languages";
import { cueTextFor } from "@/lib/pose/cueText";
import type { CueKey, ExerciseName } from "@/lib/pose/rules";
import type { PoseTelemetry } from "@/lib/pose/telemetry";
import { countWarning, createSetStats, setFacts, stepSetStats, type SetStats } from "@/lib/pose/setStats";
import { voiceStyle } from "@/lib/voiceStyle";
import type {
  DocumentScan,
  ProfilePatch,
  RecordMode,
  SessionStats,
  UserProfile,
  VoiceLog,
  WorkoutSession,
} from "@/lib/types";

// How much of a scanned document each request carries. Kept in step with the caps in lib/api.ts
// (and the routes behind them): 6000 for the coach chat, 2000 for the Prism form check.
const CHAT_DOC_CONTEXT_CHARS = 6000;
const PRISM_DOC_CONTEXT_CHARS = 2000;

/** A browser voice that has not started by now is not going to: some fail without reporting an error. */
const VOICE_START_MS = 1500;
/** A sentence takes two to four seconds. One that has not reported its end by now no longer holds up the next. */
const LINE_MAX_MS = 6000;
/** The summary after a set is two sentences. */
const SUMMARY_MAX_MS = 20_000;
/** How long "Saved 3 reps" also answers a second press of Save, instead of "No reps counted yet". */
const JUST_SAVED_MS = 6000;
/**
 * Sentences worded by Sarvam are kept on this device, so they are paid for once. They hold nothing about the user.
 * Backup wording is not kept, so Sarvam is asked again on the next visit. (v1 did not say who wrote the sentences.)
 */
const LINES_KEY = "mudracoach-lines-v2";
/** Sentences with who wrote them. */
interface WordedLines {
  lines: Lines;
  wordedBy: api.WordedBy;
}
const linesKey = (exercise: ExerciseName, languageCode: string) => `${LINES_KEY}|${exercise}|${languageCode}`;

/** Only sentences by Sarvam are ever saved. */
function readSavedLines(exercise: ExerciseName, languageCode: string): WordedLines | null {
  try {
    const lines = cleanLines(JSON.parse(window.localStorage.getItem(linesKey(exercise, languageCode)) ?? "null"), exercise, languageCode);
    return Object.keys(lines).length > 0 ? { lines, wordedBy: "sarvam" } : null;
  } catch {
    return null;
  }
}

/** A twentieth of a second of silence, played inside a tap so the reply that follows is allowed to sound. */
const SILENCE = `data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA${"gICA".repeat(133)}`;

/** True when the browser can read this language aloud for free, or has not loaded its voices yet. */
function hasFreeVoice(languageCode: string): boolean {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  const voices = window.speechSynthesis.getVoices();
  return voices.length === 0 || !!voiceForLanguage(voices, languageCode);
}
/** True when the user should be told something: bad form, or not in view. */
const needsCue = (pose: PoseTelemetry | null): pose is PoseTelemetry => pose?.source === "live" && (!pose.tracked || pose.status !== "good");

// ---------------------------------------------------------------------------
// Measured form score
// ---------------------------------------------------------------------------

/** A rep, or a set, is scored only when the form could be judged for this share of it. As in the set summary. */
const JUDGED_SHARE = 0.7;

/** What the camera saw of the form in one set. */
export interface FormTally {
  /** Reps whose form could be judged, and those of them without any form problem. */
  judged: number;
  clean: number;
  /** The rep being done: time since the user was first seen in it, and the part in which the form was judged. */
  repMs: number;
  repSeenMs: number;
  /** For holds: time the form was judged, and the part of it in good form. */
  seenMs: number;
  goodMs: number;
}

export const NO_FORM: FormTally = { judged: 0, clean: 0, repMs: 0, repSeenMs: 0, seenMs: 0, goodMs: 0 };

/** One reading later. `before` and `after` are the set's counts around `stepSetStats` for this same `pose`. */
export function stepFormTally(tally: FormTally, before: SetStats, after: SetStats, pose: PoseTelemetry): FormTally {
  const restarted = before.exercise !== pose.exercise || pose.reps < before.reps;
  const from = restarted ? createSetStats(pose.exercise) : before;
  const last = restarted ? NO_FORM : tally;
  const seen = after.watchedMs - from.watchedMs;
  const repSeenMs = last.repSeenMs + seen;
  const next: FormTally = {
    ...last,
    repSeenMs,
    repMs: repSeenMs > 0 ? last.repMs + after.liveMs - from.liveMs : 0,
    seenMs: last.seenMs + seen,
    goodMs: last.goodMs + (pose.status === "good" ? seen : 0),
  };
  const reps = pose.reps - from.reps;
  if (reps <= 0) return next;
  const wrong = (Object.keys(after.badReps) as CueKey[]).some((key) => (after.badReps[key] ?? 0) > (from.badReps[key] ?? 0));
  if (wrong || (repSeenMs > 0 && repSeenMs >= next.repMs * JUDGED_SHARE)) {
    next.judged += reps;
    if (!wrong) next.clean += reps;
  }
  return { ...next, repMs: 0, repSeenMs: 0 };
}

/**
 * The set's score, 0 to 100: the share of judged reps without a form problem, or of judged time in good form for a
 * hold. Null when too little was judged, for example squats done facing the camera, which are only counted.
 */
export function measuredFormScore(tally: FormTally, pose: PoseTelemetry): number | null {
  if (pose.exercise === "Desk Posture") return tally.seenMs >= 1000 ? Math.round((tally.goodMs / tally.seenMs) * 100) : null;
  if (tally.judged === 0 || tally.judged < pose.reps * JUDGED_SHARE) return null;
  return Math.round((tally.clean / tally.judged) * 100);
}

/** "Saved 3 reps", or the seconds of a hold. */
export function savedText(pose: Pick<PoseTelemetry, "exercise" | "reps" | "holdSeconds">): string {
  const hold = pose.exercise === "Desk Posture";
  const n = hold ? pose.holdSeconds : pose.reps;
  if (n === 0) return "Set saved";
  return `Saved ${n} ${hold ? "second" : "rep"}${n === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export const SARVAM_PRODUCTS = [
  { id: "sarvam105b", label: "Sarvam 105B" },
  { id: "prism", label: "Sarvam Prism" },
  { id: "docai", label: "Document AI" },
  { id: "saaras", label: "Saaras v4" },
  { id: "bulbul", label: "Bulbul TTS" },
  { id: "dictate", label: "Sarvam Dictate" },
  { id: "mayura", label: "Mayura Translate" },
] as const;

export type ProductId = (typeof SARVAM_PRODUCTS)[number]["id"];

/** idle = not called yet. preview = last call fell back locally. live = last call was a real Sarvam result. */
export type ProductState = "idle" | "preview" | "live";

export interface ProductStatus {
  state: ProductState;
  /** The server's explanation for a preview, when it gave one. */
  reason: string | null;
  /** Server-measured latency of the last call. Null until a call has run. */
  latencyMs: number | null;
}

export type ProductStatusMap = Record<ProductId, ProductStatus>;

export interface PrismView extends api.PrismData {
  mode: RecordMode;
  reason: string | null;
  latencyMs: number | null;
  exercise: string;
  /** The angles that were actually sent (null = not measured / not relevant to this exercise). */
  kneeAngle: number | null;
  backAngle: number | null;
  /** Where the angles came from: the user's camera or the guided demo figure. */
  poseSource: "live" | "demo";
}

export interface CoachView extends api.ChatData {
  mode: RecordMode;
  reason: string | null;
  latencyMs: number | null;
  /** Language the reply was requested in. */
  languageCode: string;
}

export interface VoiceCue {
  text: string;
  languageCode: string;
  /** live = Bulbul audio. preview = no Sarvam audio was generated. */
  mode: RecordMode;
  latencyMs: number | null;
  /** What actually made sound: Bulbul audio, the browser's own voice, or nothing. */
  spokenBy: "bulbul" | "browser" | "none";
  /** True for a correction the app gave by itself, false or missing for one the user asked for. */
  auto?: boolean;
  /** The fixed sentence this is, so it can be shown again in another language. */
  cueKey?: CueKey;
  /** Who worded the text: Sarvam 105B, or the backup. Missing for ready-made phrases and coach replies. */
  wordedBy?: api.WordedBy;
  /** What was heard is the recorded Sarvam Bulbul sentence for `cueKey`, which can differ from the words in `text`. */
  recorded?: boolean;
  /** There was something to play, but the browser did not allow it. A tap on the play button makes it heard. */
  unheard?: boolean;
}

/** Whose sentences the warnings use for this exercise and language. */
export interface WarningSource {
  state: "ready-made" | "writing" | "written";
  /** Why the ready-made sentences are used, when written ones were asked for. */
  reason: string | null;
}

export interface VoiceCommandView {
  /** Empty when nothing was transcribed. Never a sample or invented sentence. */
  transcript: string;
  mode: RecordMode;
  model: string | null;
}

export interface DocumentView extends api.DocumentData {
  mode: RecordMode;
  reason: string | null;
  docType: string;
  /** True when the scan was detected or submitted as a lab report (blocks syncing into physio note). */
  detectedLabReport: boolean;
  /** Language code captured when this scan was created or reopened. */
  languageCode: string;
  /** True once the scan is stored in the user's history. */
  saved: boolean;
  /** True when the text was copied into the profile's physio note. */
  syncedToProfile: boolean;
  /**
   * Checked results and suggestions for a lab report.
   * "none": not a lab report. "loading": being prepared. "ready": `insights` is set.
   * "unavailable": could not be prepared; `insightsNote` says why.
   */
  insightsState: "none" | "loading" | "ready" | "unavailable";
  insights: ReportInsights | null;
  insightsNote: string | null;
  /** Set when this view was opened from the saved scans list: that scan's id and date. */
  scanId?: string;
  savedAt?: string;
}

export interface LogEntry {
  id: string;
  cleanText: string;
  languageCode: string;
  mode: RecordMode;
  createdAt: string;
  /** False for a log that only exists in this browser tab (signed out, or the save failed). */
  saved: boolean;
  /** True for a note the user typed; false for one they spoke. */
  typed: boolean;
}

export interface TranslationView {
  text: string;
  targetLanguageCode: string;
  mode: RecordMode;
  translated: boolean;
}

export interface ParentsMessage {
  text: string;
  mode: RecordMode;
}

export interface CoachNotice {
  kind: "info" | "preview" | "error";
  text: string;
}

export interface CoachBusy {
  evaluating: boolean;
  voice: boolean;
  dictating: boolean;
  scanning: boolean;
  translating: boolean;
  parents: boolean;
  saving: boolean;
  loadingHistory: boolean;
}

export interface EvaluateOptions {
  /** Pose to evaluate. Defaults to the latest pose given to `trackPose`. */
  pose?: PoseTelemetry;
  /** Something the athlete said or typed (e.g. a pain report). */
  userNote?: string;
  /** Speak the resulting cue. Default true. */
  autoSpeak?: boolean;
  /** Also save the workout session (with this Prism event) afterwards. Default false. */
  save?: boolean;
}

export interface ScanInput {
  file: File;
  /** e.g. "physio_note", "blood_report", "food_label". Default "physio_note". */
  docType?: string;
  /** Copy the parsed text into the profile's active physio note (real, live-parsed uploads only). */
  syncToProfile?: boolean;
}

export interface UseCoachOptions {
  user: UserProfile | null;
  language: IndianLanguage;
  exercise: ExerciseName;
  /** Usually `useAuth().updateProfile`. Needed only for `syncToProfile` scans. */
  updateProfile?: (patch: ProfilePatch) => Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }>;
  /** Called after any metered Sarvam API call completes so the UI balance refreshes immediately. */
  onUsageChanged?: () => void;
}

/** randomUUID exists only on https and localhost, so a phone opening the app by plain address gets the long way. */
function newSetId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const hex = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** A set that was finished but not stored. It holds exactly what will be sent again. */
export interface UnsavedSet {
  input: api.NewSessionInput;
  holdSeconds: number;
}

export interface UseCoachResult {
  products: ProductStatusMap;
  /** How many of the 7 products returned a real Sarvam result on their last call. */
  liveCount: number;
  /** Reps counted from the user's own camera for the current exercise. Starts at 0; demo reps do not count. */
  reps: number;
  prism: PrismView | null;
  coach: CoachView | null;
  voiceCue: VoiceCue | null;
  voiceCommand: VoiceCommandView | null;
  document: DocumentView | null;
  translation: TranslationView | null;
  parentsMessage: ParentsMessage | null;
  logs: LogEntry[];
  sessions: WorkoutSession[];
  stats: SessionStats | null;
  scans: DocumentScan[];
  health: api.DbHealthStatus | null;
  busy: CoachBusy;
  notice: CoachNotice | null;

  trackPose: (pose: PoseTelemetry) => void;
  evaluateForm: (options?: EvaluateOptions) => Promise<void>;
  sendVoiceCommand: (audio: Blob) => Promise<void>;
  quickCoachPrompt: (text: string) => Promise<void>;
  dictateLog: (audio: Blob) => Promise<void>;
  /** Saves a typed note; true when it was saved. */
  addNote: (text: string) => Promise<boolean>;
  scanDocument: (input: ScanInput) => Promise<void>;
  translateReply: (targetLanguageCode?: string) => Promise<void>;
  parentsCheckIn: () => Promise<void>;
  replayCue: () => Promise<void>;
  /** Says the number of a counted rep. False when it did not, because something else is being said or it has no recording. */
  sayRep: (reps: number, onFail: () => void) => boolean;
  /** Stops an automatic correction that is being spoken; leaves a requested reply playing. */
  stopAutoCue: () => void;
  /** Takes the automatic correction off the screen. A sentence already being spoken is heard to its end. */
  clearAutoCue: () => void;
  /** A form problem lasted: speak the instant phrase, and fetch a tip for this exact fault. */
  correctForm: (pose: PoseTelemetry) => void;
  warningSource: WarningSource;
  /** Has the server write the warnings for this exercise and language, unless they are already here. */
  prepareWarnings: (exercise: ExerciseName, languageCode: string) => Promise<void>;
  /** The sentence for a mistake: the written one when there is one, else the ready-made one. */
  warningText: (cueKey: CueKey) => string;
  /** Who wrote that sentence. Null for a ready-made one. */
  warningWordedBy: (cueKey: CueKey) => api.WordedBy | null;
  /** Call first thing inside a tap whose spoken answer comes later: phones only play what a tap has allowed. */
  unlockVoice: () => void;
  /** The set is over: the server sums up what was counted in it. `pose` is its last reading. */
  finishSet: (pose?: PoseTelemetry) => Promise<void>;
  /** The set was thrown away: nothing is said about it. */
  dropSet: () => void;
  /** Saves the set just done on camera. `pose` defaults to the latest one tracked. */
  saveSession: (pose?: PoseTelemetry, opts?: { keepOnFailure?: boolean }) => Promise<boolean>;
  /** Finished sets that could not be saved, oldest first. Kept while the app is open, whichever tab is showing. */
  unsavedSets: UnsavedSet[];
  retryUnsavedSets: () => Promise<void>;
  discardUnsavedSets: () => void;
  /** Saves sets done away from the camera. No AI call. */
  logManualSets: (input: { exercise: string; reps: number; sets: number }) => Promise<boolean>;
  loadHistory: () => Promise<void>;
  clearDocument: () => void;
  /** Opens a saved scan again without uploading it. */
  openScan: (scan: DocumentScan) => void;
  /** Closes the open report if it is the saved scan with this id. */
  closeScan: (id: string) => void;
  clearNotice: () => void;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

const IDLE: ProductStatus = { state: "idle", reason: null, latencyMs: null };

function initialProducts(): ProductStatusMap {
  return {
    sarvam105b: { ...IDLE },
    prism: { ...IDLE },
    docai: { ...IDLE },
    saaras: { ...IDLE },
    bulbul: { ...IDLE },
    dictate: { ...IDLE },
    mayura: { ...IDLE },
  };
}

/** Enough history for the week, the streak and the daily target even when many sets are logged in a day. */
const HISTORY_SETS = 200;

const NOT_BUSY: CoachBusy = {
  evaluating: false,
  voice: false,
  dictating: false,
  scanning: false,
  translating: false,
  parents: false,
  saving: false,
  loadingHistory: false,
};

/** The log type of a note that was typed, not dictated. */
const TYPED_NOTE = "typed";
/** Longest typed note that is saved. */
export const MAX_NOTE_CHARS = 2000;

function toLogEntry(log: VoiceLog): LogEntry {
  return {
    id: log.id,
    cleanText: log.cleanText,
    languageCode: log.languageCode,
    mode: log.mode,
    createdAt: log.createdAt,
    saved: true,
    typed: log.logType === TYPED_NOTE,
  };
}

/** Angles to send for this pose. Unmeasured or irrelevant values are null, never substituted. */
function anglesForPrism(pose: PoseTelemetry | null): { kneeAngle: number | null; backAngle: number | null; shoulderSymmetry: number | null } {
  if (!pose || !pose.tracked) return { kneeAngle: null, backAngle: null, shoulderSymmetry: null };
  switch (pose.exercise) {
    case "Squat":
      // A clean rep is judged at its deepest point, not on the standing frame that follows it.
      if (pose.status === "good" && pose.lastRepBottomAngle !== null) {
        return {
          kneeAngle: pose.lastRepBottomAngle,
          backAngle: pose.lastRepMinBackAngle ?? pose.backAngle,
          shoulderSymmetry: pose.shoulderSymmetry,
        };
      }
      return { kneeAngle: pose.kneeAngle, backAngle: pose.backAngle, shoulderSymmetry: pose.shoulderSymmetry };
    case "Desk Posture":
      return { kneeAngle: null, backAngle: pose.backAngle, shoulderSymmetry: pose.shoulderSymmetry };
    case "Surya Namaskar":
      // The torso is meant to fold and go horizontal here, so "back uprightness" would mislead.
      return { kneeAngle: pose.kneeAngle, backAngle: null, shoulderSymmetry: null };
    case "Pushup":
      // Neither a knee angle nor torso uprightness describes a pushup. The elbow angle is not a knee angle.
      return { kneeAngle: null, backAngle: null, shoulderSymmetry: null };
  }
}

function metric(label: string, value: number | null): string {
  return label && value !== null ? `${label} ${Math.round(value)} deg` : "";
}

function describePose(pose: PoseTelemetry | null): string {
  if (!pose) return "";
  const who = pose.source === "live" ? "Athlete's camera" : "Guided demo figure (not the athlete)";
  if (!pose.tracked) return `${who}: no angles measured. ${pose.formHint || "Body not fully visible."}`;
  const parts = [
    metric(pose.primaryMetricLabel, pose.primaryMetricValue),
    metric(pose.secondaryMetricLabel, pose.secondaryMetricValue),
    pose.exercise === "Desk Posture" ? `good posture held ${pose.holdSeconds}s` : `reps ${pose.reps}`,
  ].filter(Boolean);
  return `${who}: ${parts.join(", ")}. On-device form check: ${pose.status}. ${pose.formHint}`;
}

function base64AudioUrl(audioBase64: string): string {
  // Bulbul returns WAV audio as base64.
  return `data:audio/wav;base64,${audioBase64}`;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useCoach(options: UseCoachOptions): UseCoachResult {
  const { user, language, exercise, updateProfile, onUsageChanged } = options;

  const [products, setProducts] = useState<ProductStatusMap>(initialProducts);
  const [reps, setReps] = useState(0);
  const [prism, setPrism] = useState<PrismView | null>(null);
  const [coach, setCoach] = useState<CoachView | null>(null);
  const [voiceCue, setVoiceCue] = useState<VoiceCue | null>(null);
  const [voiceCommand, setVoiceCommand] = useState<VoiceCommandView | null>(null);
  const [document, setDocument] = useState<DocumentView | null>(null);
  const [translation, setTranslation] = useState<TranslationView | null>(null);
  const [parentsMessage, setParentsMessage] = useState<ParentsMessage | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [sessions, setSessions] = useState<WorkoutSession[]>([]);
  const [stats, setStats] = useState<SessionStats | null>(null);
  const [scans, setScans] = useState<DocumentScan[]>([]);
  const [health, setHealth] = useState<api.DbHealthStatus | null>(null);
  const [busy, setBusyState] = useState<CoachBusy>(NOT_BUSY);
  const [notice, setNotice] = useState<CoachNotice | null>(null);

  // Latest values for use inside async callbacks.
  const userRef = useRef(user);
  const languageRef = useRef(language);
  const exerciseRef = useRef(exercise);
  const updateProfileRef = useRef(updateProfile);
  const onUsageChangedRef = useRef(onUsageChanged);
  const documentRef = useRef<DocumentView | null>(null);
  const coachRef = useRef<CoachView | null>(null);
  const voiceCueRef = useRef<VoiceCue | null>(null);
  userRef.current = user;
  languageRef.current = language;
  exerciseRef.current = exercise;
  updateProfileRef.current = updateProfile;
  onUsageChangedRef.current = onUsageChanged;
  documentRef.current = document;
  coachRef.current = coach;
  voiceCueRef.current = voiceCue;

  const poseRef = useRef<PoseTelemetry | null>(null);
  const repsRef = useRef(0);
  const evaluatingRef = useRef(false);
  const savingRef = useRef(false);
  const scanSeqRef = useRef(0);
  const sessionGenRef = useRef(0);
  const [unsavedSets, setUnsavedSets] = useState<UnsavedSet[]>([]);
  const unsavedRef = useRef<UnsavedSet[]>([]);
  const changeUnsaved = useCallback((change: (sets: UnsavedSet[]) => UnsavedSet[]) => {
    unsavedRef.current = change(unsavedRef.current);
    setUnsavedSets(unsavedRef.current);
  }, []);
  /** Only the newest re-read of the saved sets may write them. */
  const setsRefreshRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** The one element that speaks requested replies. Once a tap has played it, a phone lets it play again later. */
  const replyAudioRef = useRef<HTMLAudioElement | null>(null);
  const voiceUnlockedRef = useRef(false);
  /** Goes up each time speech is stopped, so a reply that was cut short is not reported as blocked. */
  const stopsRef = useRef(0);
  const lastSavedRef = useRef<{ text: string; at: number } | null>(null);
  const localIdRef = useRef(0);
  /** The last Prism evaluation, kept so `saveSession` can persist it with the session. */
  const lastEvalRef = useRef<{ event: api.NewPrismEventInput; exercise: string; swappedExercise: string | null } | null>(null);

  const setBusy = useCallback((patch: Partial<CoachBusy>) => {
    setBusyState((prev) => ({ ...prev, ...patch }));
  }, []);

  /** The only place a product's state changes. `live` requires the envelope to say so. */
  const markProduct = useCallback((id: ProductId, envelopeMode: RecordMode, reason: string | null, latencyMs: number | null) => {
    setProducts((prev) => ({
      ...prev,
      [id]: { state: envelopeMode === "live" ? "live" : "preview", reason, latencyMs },
    }));
  }, []);

  // --- pose ---------------------------------------------------------------

  /** The written sentences by exercise and language. */
  const linesRef = useRef(new Map<string, WordedLines>());
  const linesPendingRef = useRef(new Set<string>());
  const [warningSource, setWarningSource] = useState<WarningSource>({ state: "ready-made", reason: null });
  /** Which way of saying it comes next, and which mistakes were told since the form was last right. */
  const waysRef = useRef<{ next: Partial<Record<CueKey, number>>; told: Set<CueKey> }>({ next: {}, told: new Set() });
  const setStatsRef = useRef(createSetStats("Squat"));
  const formTallyRef = useRef(NO_FORM);
  /** Bulbul refused in this set, so it is not asked again until the next one. */
  const noBulbulRef = useRef(false);

  const trackPose = useCallback((pose: PoseTelemetry) => {
    const last = poseRef.current;
    if (!last || last.source !== pose.source || last.exercise !== pose.exercise || pose.reps < last.reps) noBulbulRef.current = false;
    poseRef.current = pose;
    if (pose.source === "live") {
      const before = setStatsRef.current;
      setStatsRef.current = stepSetStats(before, pose, performance.now());
      formTallyRef.current = stepFormTally(formTallyRef.current, before, setStatsRef.current, pose);
    }
    // Only the user's own camera counts as their reps.
    const nextReps = pose.source === "live" ? pose.reps : 0;
    if (nextReps !== repsRef.current) {
      repsRef.current = nextReps;
      setReps(nextReps);
    }
  }, []);

  // --- audio --------------------------------------------------------------

  /** The automatic correction being spoken now, by either voice; null for none, or for a requested reply. */
  const autoCueRef = useRef<{ audio: HTMLAudioElement | null; startedAt: number; maxMs: number } | null>(null);
  /** Bulbul audio of automatic corrections, so a repeated one costs nothing. */
  const autoAudioRef = useRef(new Map<string, string>());
  /** Runs once when that correction has been spoken to its end; dropped when it is cut short. */
  const afterAutoCueRef = useRef<(() => void) | null>(null);
  /** A set summary waiting for the warning being spoken. It comes before any later warning and is not dropped. */
  const waitingSummaryRef = useRef<(() => void) | null>(null);

  const unlockVoice = useCallback(() => {
    if (typeof window === "undefined" || voiceUnlockedRef.current) return;
    const audio = (replyAudioRef.current ??= new Audio());
    if (audioRef.current === audio) {
      if (!audio.paused) return; // a reply is being heard, so it is allowed already
      audioRef.current = null;
    }
    audio.src = SILENCE;
    audio.play().then(
      () => {
        voiceUnlockedRef.current = true;
      },
      () => undefined // not inside a tap, or a reply took its place: the next tap tries again
    );
  }, []);

  const stopAudio = useCallback(() => {
    stopsRef.current += 1;
    stopRepNumber();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    autoCueRef.current?.audio?.pause();
    autoCueRef.current = null;
    afterAutoCueRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  /** Stops an automatic correction mid-sentence. A reply the user asked for is left alone. */
  const stopAutoCue = useCallback(() => {
    afterAutoCueRef.current = null;
    if (!autoCueRef.current) return;
    autoCueRef.current?.audio?.pause();
    autoCueRef.current = null;
    afterAutoCueRef.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const clearAutoCue = useCallback(() => {
    afterAutoCueRef.current = null;
    // The next time these mistakes come up, they are said in another way.
    const ways = waysRef.current;
    for (const key of ways.told) ways.next[key] = (ways.next[key] ?? 0) + 1;
    ways.told.clear();
    setVoiceCue((cue) => (cue?.auto ? null : cue));
  }, []);

  /** True while something the user asked for is being spoken: a coach reply, or a cue they replayed. */
  const requestedSpeechPlaying = useCallback(() => {
    const audio = audioRef.current;
    if (audio && !audio.paused && !audio.ended) return true;
    return typeof window !== "undefined" && "speechSynthesis" in window && window.speechSynthesis.speaking && !autoCueRef.current;
  }, []);

  useEffect(() => stopAudio, [stopAudio]);

  // Browsers load their voices only once asked, so ask now: the first correction must know what is there.
  useEffect(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.getVoices();
  }, []);

  /**
   * Shows an automatic correction and speaks it. A recorded Sarvam Bulbul clip starts at once and is free, also
   * when the words shown were written for this set and differ a little from the recording. Without a clip the
   * browser's own voice, also free, goes next; Bulbul speaks when the browser has no voice for the language,
   * or when that voice does not start.
   */
  const speakAuto = useCallback(
    (text: string, languageCode: string, opts: { cueKey?: CueKey; wordedBy?: api.WordedBy; summary?: boolean }) => {
      const show = (spokenBy: VoiceCue["spokenBy"], mode: RecordMode = "preview", latencyMs: number | null = null, recorded = false) =>
        setVoiceCue({ text, languageCode, mode, latencyMs, spokenBy, auto: !opts.summary, cueKey: opts.cueKey, recorded, wordedBy: opts.wordedBy });
      // Never talk over a reply the user asked for: the correction is shown, not spoken.
      if (typeof window === "undefined" || requestedSpeechPlaying()) return show("none");

      stopAudio();
      const line: { audio: HTMLAudioElement | null; startedAt: number; maxMs: number } = { audio: null, startedAt: Date.now(), maxMs: opts.summary ? SUMMARY_MAX_MS : LINE_MAX_MS };
      autoCueRef.current = line;
      // A cancelled cue reports its end late, so it may only clear the mark if it is still its own.
      const current = () => autoCueRef.current === line;
      const done = () => {
        if (!current()) return;
        autoCueRef.current = null;
        const after = waitingSummaryRef.current ?? afterAutoCueRef.current;
        afterAutoCueRef.current = null;
        // Some browsers still report "speaking" inside this event, so the next line waits a moment.
        if (after) window.setTimeout(after, 100);
      };

      const viaBulbul = async () => {
        const key = `${languageCode}|${userRef.current?.coachingTone ?? ""}|${text}`;
        let audioBase64 = autoAudioRef.current.get(key) ?? null;
        let latencyMs: number | null = null;
        if (!audioBase64 && !noBulbulRef.current) {
          const gen = sessionGenRef.current;
          const res = await api.sarvamTts(text, languageCode);
          if (sessionGenRef.current !== gen) return;
          onUsageChangedRef.current?.();
          if (res.ok) {
            markProduct("bulbul", res.mode, res.reason, res.latencyMs);
            latencyMs = res.latencyMs;
            if (res.mode === "live") audioBase64 = res.data.audioBase64;
            else if (current()) setNotice({ kind: "preview", text: `This browser has no voice for your language. ${res.reason ?? ""}`.trim() });
          }
          if (audioBase64) autoAudioRef.current.set(key, audioBase64);
          else noBulbulRef.current = true; // a limit or an outage: stop asking until the next set
        }
        // Form was fixed, or something else is being said: the audio is kept for the next time.
        if (!current()) return;
        if (!audioBase64) return done();
        try {
          const audio = new Audio(base64AudioUrl(audioBase64));
          line.audio = audio;
          audio.onended = done;
          audio.onerror = done;
          await audio.play();
          if (current()) show("bulbul", "live", latencyMs);
        } catch {
          done(); // e.g. the browser blocked autoplay; the cue text is still shown
        }
      };

      const viaBrowser = () => {
      const synth = "speechSynthesis" in window ? window.speechSynthesis : null;
      const voices = synth?.getVoices() ?? [];
      const voice = voiceForLanguage(voices, languageCode);
      // An empty list only means the browser has not loaded its voices yet, so it still gets its chance.
      if (!synth || (!voice && voices.length > 0)) {
        show("none");
        void viaBulbul();
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = languageCode;
        if (voice) utterance.voice = voice;
        // The coaching style chosen in Profile sets how fast and how high the correction is spoken.
        const style = voiceStyle(userRef.current?.coachingTone);
        utterance.rate = style.rate;
        utterance.pitch = style.pitch;
        let started = false;
        let handedOver = false;
        const handOver = () => {
          if (started || handedOver || !current()) return;
          handedOver = true;
          synth.cancel();
          void viaBulbul();
        };
        utterance.onstart = () => {
          started = true;
        };
        utterance.onend = () => {
          if (!handedOver) done();
        };
        utterance.onerror = () => {
          if (started) done();
          else handOver();
        };
        window.setTimeout(handOver, VOICE_START_MS);
        synth.speak(utterance);
        show("browser");
      } catch {
        show("none");
        void viaBulbul();
      }
      };

      const clip = opts.cueKey ? clipUrlFor(opts.cueKey, languageCode) : null;
      if (!clip || wordingToSpeak(text, clip !== null) !== null) return viaBrowser();
      const audio = new Audio(clipSource(clip));
      audio.playbackRate = voiceStyle(userRef.current?.coachingTone).rate;
      line.audio = audio;
      let handedOver = false;
      const giveUp = () => {
        if (handedOver || !current()) return;
        handedOver = true;
        line.audio = null;
        viaBrowser();
      };
      audio.onended = done;
      audio.onerror = giveUp;
      show("bulbul", "live", null, true);
      audio.play().catch(giveUp);
    },
    [markProduct, requestedSpeechPlaying, stopAudio]
  );

  /** Bulbul first; the browser's voice only when the server says no Sarvam audio was made. */
  const speak = useCallback(
    async (text: string, languageCode: string, from: Pick<VoiceCue, "wordedBy" | "cueKey"> = {}): Promise<VoiceCue | null> => {
      const forUser = userRef.current?.id ?? null;
      const gen = sessionGenRef.current;
      /** Always the same element, so the permission a tap gave it lasts. A new source resets the speed. */
      const play = (src: string, rate = 1): Promise<boolean> => {
        const audio = (replyAudioRef.current ??= new Audio());
        audio.src = src;
        audio.playbackRate = rate;
        audioRef.current = audio;
        return audio.play().then(() => true, () => false);
      };
      // The sentence for a mistake is already recorded, so saying it needs no AI call.
      const clip = (from.cueKey && clipUrlFor(from.cueKey, languageCode)) || clipUrlForText(text, languageCode);
      if (clip) {
        stopAudio();
        const stops = stopsRef.current;
        const played = await play(clipSource(clip), voiceStyle(userRef.current?.coachingTone).rate);
        if (sessionGenRef.current !== gen || stopsRef.current !== stops) return null;
        const cue: VoiceCue = { text, languageCode, mode: "live", latencyMs: null, spokenBy: played ? "bulbul" : "none", recorded: true, unheard: !played, ...from };
        setVoiceCue(cue);
        return cue;
      }
      const res = await api.sarvamTts(text, languageCode);
      onUsageChangedRef.current?.();
      if (sessionGenRef.current !== gen || (userRef.current?.id ?? null) !== forUser) return null;
      if (!res.ok) {
        setNotice({ kind: "error", text: res.error });
        return null;
      }
      markProduct("bulbul", res.mode, res.reason, res.latencyMs);

      let spokenBy: VoiceCue["spokenBy"] = "none";
      let unheard = false; // the browser blocked it; the cue text is still shown
      stopAudio();
      const stops = stopsRef.current;
      if (res.mode === "live" && res.data.audioBase64) {
        if (await play(base64AudioUrl(res.data.audioBase64))) spokenBy = "bulbul";
        else unheard = true;
      } else if (res.data.browserSpeechFallback && typeof window !== "undefined" && "speechSynthesis" in window) {
        const synth = window.speechSynthesis;
        const voices = synth.getVoices();
        const voice = voiceForLanguage(voices, languageCode);
        // An empty list only means the voices are not loaded yet. Without a voice, another tap would not help either.
        if (voice || voices.length === 0) {
          const utterance = new SpeechSynthesisUtterance(res.data.text || text);
          utterance.lang = languageCode;
          if (voice) utterance.voice = voice;
          const style = voiceStyle(userRef.current?.coachingTone);
          utterance.rate = style.rate;
          utterance.pitch = style.pitch;
          const started = await new Promise<boolean>((resolve) => {
            utterance.onstart = () => resolve(true);
            utterance.onerror = () => resolve(false);
            window.setTimeout(() => resolve(false), VOICE_START_MS);
            synth.speak(utterance);
          });
          if (started) spokenBy = "browser";
          else unheard = true;
          if (!started && stopsRef.current === stops) synth.cancel();
        }
      }

      if (sessionGenRef.current !== gen || (userRef.current?.id ?? null) !== forUser) {
        stopAudio();
        return null;
      }
      if (stopsRef.current !== stops) return null; // something newer has been said or shown since
      const cue: VoiceCue = { text, languageCode, mode: res.mode, latencyMs: res.latencyMs, spokenBy, unheard, ...from };
      setVoiceCue(cue);
      return cue;
    },
    [markProduct, stopAudio]
  );

  const sayRep = useCallback(
    (count: number, onFail: () => void): boolean => {
      const line = autoCueRef.current;
      // Some voices never report their end, so a correction counts as over after its longest time.
      if ((line && Date.now() - line.startedAt < line.maxMs) || requestedSpeechPlaying()) return false;
      return sayRepNumber(count, languageRef.current.code, onFail);
    },
    [requestedSpeechPlaying]
  );

  const replayCue = useCallback(async () => {
    unlockVoice();
    const cue = voiceCueRef.current;
    if (!cue) {
      setNotice({ kind: "info", text: "There is no coaching cue yet. Run a form check first." });
      return;
    }
    await speak(cue.text, cue.languageCode, { wordedBy: cue.wordedBy, cueKey: cue.cueKey });
  }, [speak, unlockVoice]);

  // --- history ------------------------------------------------------------

  const loadHistory = useCallback(async () => {
    if (!userRef.current) return;
    const forUser = userRef.current.id;
    const setsSeq = ++setsRefreshRef.current; // this read is newer than any refresh still on its way
    setBusy({ loadingHistory: true });
    const [sessionsRes, scansRes, logsRes] = await Promise.all([api.listSessions(HISTORY_SETS), api.listScans(), api.listLogs()]);
    setBusy({ loadingHistory: false });
    if (userRef.current?.id !== forUser) return; // signed out or switched account meanwhile

    // A set saved while this was loading has started a newer read of its own.
    if (sessionsRes.ok && setsRefreshRef.current === setsSeq) {
      setSessions(sessionsRes.data.sessions);
      setStats(sessionsRes.data.stats);
    }
    if (scansRes.ok) setScans(scansRes.data.scans);
    if (logsRes.ok) {
      const saved = logsRes.data.logs.map(toLogEntry);
      // Keep logs that only exist in this tab on top of the saved ones.
      setLogs((prev) => [...prev.filter((entry) => !entry.saved), ...saved]);
    }
    const failed = [sessionsRes, scansRes, logsRes].find((r) => !r.ok);
    if (failed && !failed.ok) setNotice({ kind: "error", text: `Could not load your saved history: ${failed.error}` });
  }, [setBusy]);

  const userId = user?.id ?? null;
  useEffect(() => {
    // Always clear account-bound transient state, history and audio when signing out or switching accounts.
    sessionGenRef.current += 1;
    scanSeqRef.current += 1;
    stopAudio();
    setProducts(initialProducts());
    setReps(0);
    repsRef.current = 0;
    poseRef.current = null;
    setDocument(null);
    setPrism(null);
    setCoach(null);
    setVoiceCue(null);
    autoAudioRef.current.clear();
    noBulbulRef.current = false;
    setStatsRef.current = createSetStats("Squat");
    formTallyRef.current = NO_FORM;
    lastSavedRef.current = null;
    setVoiceCommand(null);
    setTranslation(null);
    setParentsMessage(null);
    setNotice(null);
    changeUnsaved(() => []);
    setSessions([]);
    setStats(null);
    setScans([]);
    setLogs([]);
    lastEvalRef.current = null;

    if (userId) {
      void loadHistory();
    }
  }, [userId, loadHistory, stopAudio]);

  const isAdmin = Boolean(user?.isAdmin);
  useEffect(() => {
    if (!isAdmin) {
      setHealth(null);
      return;
    }
    let cancelled = false;
    void api.getDbHealth().then((res) => {
      if (!cancelled && res.ok) setHealth(res.data);
    });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  // A translation belongs to the language it was made for.
  const languageCode = language.code;
  useEffect(() => {
    setTranslation(null);
  }, [languageCode]);

  // --- save session (+ Prism event) ----------------------------------------

  /** Shows new sets everywhere at once, then re-reads the totals from the server. */
  const addSaved = useCallback((added: WorkoutSession[]) => {
    const gen = sessionGenRef.current;
    const seq = ++setsRefreshRef.current;
    setSessions((prev) => [...added, ...prev]);
    setStats((prev) =>
      prev && {
        ...prev,
        totalReps: prev.totalReps + added.reduce((sum, s) => sum + s.reps, 0),
        totalSessions: prev.totalSessions + added.length,
      }
    );
    void api.listSessions(HISTORY_SETS).then((refreshed) => {
      if (!refreshed.ok || sessionGenRef.current !== gen || setsRefreshRef.current !== seq) return;
      setSessions(refreshed.data.sessions);
      setStats(refreshed.data.stats);
    });
  }, []);

  const logManualSets = useCallback(
    async (input: { exercise: string; reps: number; sets: number }): Promise<boolean> => {
      const gen = sessionGenRef.current;
      const res = await api.createManualSets(input);
      if (sessionGenRef.current !== gen) return false;
      if (!res.ok) {
        setNotice({ kind: "error", text: `Could not log the set: ${res.error}` });
        return false;
      }
      addSaved(res.data.sessions);
      setNotice({ kind: "info", text: input.sets === 1 ? "Set logged." : `${input.sets} sets logged.` });
      return true;
    },
    [addSaved]
  );

  const saveSession = useCallback(async (given?: PoseTelemetry, opts: { keepOnFailure?: boolean } = {}): Promise<boolean> => {
    if (savingRef.current) return false;
    const currentUser = userRef.current;
    if (!currentUser) {
      setNotice({ kind: "info", text: "Sign in to save your workout." });
      return false;
    }
    const pose = given ?? poseRef.current;
    if (!pose || pose.source !== "live") {
      setNotice({
        kind: "info",
        text: "The guided demo is not your workout, so it is not saved. Turn on the camera to record your own reps.",
      });
      return false;
    }

    // The count goes back to 0 after a save. Pressing Save again just then is answered with what was saved.
    const justSaved = lastSavedRef.current;
    if (justSaved && Date.now() - justSaved.at < JUST_SAVED_MS && (pose.exercise === "Desk Posture" ? pose.holdSeconds : pose.reps) === 0) {
      setNotice({ kind: "info", text: justSaved.text });
      return false;
    }

    // An empty set would count as a day trained. Desk posture is held, not repeated, so it never has reps.
    if (pose.reps === 0 && pose.exercise !== "Desk Posture") {
      setNotice({ kind: "info", text: "No reps counted yet. Do at least one rep, then save the set." });
      return false;
    }

    const lastEval = lastEvalRef.current && lastEvalRef.current.exercise === pose.exercise ? lastEvalRef.current : null;
    // Without an AI form check the score is what the camera measured, up to and including this last reading.
    const counted = stepSetStats(setStatsRef.current, pose, performance.now());
    const measured = measuredFormScore(stepFormTally(formTallyRef.current, setStatsRef.current, counted, pose), pose);
    const usesKnee = pose.exercise === "Squat" || pose.exercise === "Surya Namaskar";
    const usesBack = pose.exercise === "Squat" || pose.exercise === "Desk Posture";

    // Squats counted from the front have no angles. The pose at the moment of saving says nothing about them.
    const countedSquat = pose.exercise === "Squat" && pose.reps > 0;

    const forUser = currentUser.id;
    const gen = sessionGenRef.current;
    savingRef.current = true;
    setBusy({ saving: true });
    const input: api.NewSessionInput = {
      id: newSetId(),
      exercise: pose.exercise,
      reps: pose.reps,
      avgKneeAngle: usesKnee ? pose.lastRepBottomAngle ?? (countedSquat ? null : pose.kneeAngle) : null,
      avgBackAngle: usesBack ? pose.lastRepMinBackAngle ?? (countedSquat ? null : pose.backAngle) : null,
      formScore: lastEval ? Math.round(lastEval.event.formScore * 100) : measured,
      swappedExercise: lastEval?.swappedExercise ?? null,
      languageCode: languageRef.current.code,
      // "live" means a real Sarvam result is attached. Reps counted on-device alone do not make it live.
      mode: lastEval?.event.mode ?? "preview",
      prismEvent: lastEval?.event ?? null,
    };
    const res = await api.createSession(input);
    savingRef.current = false;
    setBusy({ saving: false });

    if (sessionGenRef.current !== gen || userRef.current?.id !== forUser) return false;
    if (!res.ok) {
      setNotice({ kind: "error", text: `Could not save the session: ${res.error}` });
      if (opts.keepOnFailure) {
        changeUnsaved((sets) => [...sets, { input, holdSeconds: pose.holdSeconds }]);
        if (lastEvalRef.current === lastEval) lastEvalRef.current = null; // it belongs to the kept set
      }
      return false;
    }
    lastEvalRef.current = null; // this Prism event is now stored; do not attach it to another session
    addSaved([res.data.session]);
    const text = `${savedText(pose)}${res.data.prismEvent && lastEval?.event.mode === "live" ? " with the Prism form check" : ""}.`;
    lastSavedRef.current = { text, at: Date.now() };
    setNotice({ kind: "info", text });
    return true;
  }, [addSaved, changeUnsaved, setBusy]);

  const retryUnsavedSets = useCallback(async () => {
    if (savingRef.current) return;
    const gen = sessionGenRef.current;
    const waiting = unsavedRef.current;
    savingRef.current = true;
    setBusy({ saving: true });
    let error: string | null = null;
    let done = 0;
    for (const set of waiting) {
      const res = await api.createSession(set.input);
      if (sessionGenRef.current !== gen) break;
      if (!res.ok) {
        error = res.error;
        break;
      }
      done += 1;
      changeUnsaved((sets) => sets.filter((s) => s !== set));
      addSaved([res.data.session]);
    }
    savingRef.current = false;
    setBusy({ saving: false });
    if (sessionGenRef.current !== gen) return;
    if (error) setNotice({ kind: "error", text: `Could not save the session: ${error}` });
    else if (done > 0) setNotice({ kind: "info", text: done === 1 ? "Session saved." : `${done} sets saved.` });
  }, [addSaved, changeUnsaved, setBusy]);

  const discardUnsavedSets = useCallback(() => changeUnsaved(() => []), [changeUnsaved]);

  // --- evaluate form: Prism -> 105B -> Bulbul -------------------------------

  const evaluateForm = useCallback(
    async (opts: EvaluateOptions = {}): Promise<void> => {
      unlockVoice();
      if (evaluatingRef.current) return; // one coaching round at a time (protects the shared rate limit)
      const forUser = userRef.current?.id ?? null;
      const gen = sessionGenRef.current;
      const sameSession = () => sessionGenRef.current === gen && (userRef.current?.id ?? null) === forUser;
      evaluatingRef.current = true;
      setBusy({ evaluating: true });

      try {
        const pose = opts.pose ?? poseRef.current;
        const lang = languageRef.current;
        const currentExercise = pose?.exercise ?? exerciseRef.current;

        const userNote = (opts.userNote ?? "").trim();
        const doc = documentRef.current;
        // The coach reads only a few thousand characters of a scan, so it gets the lines that matter
        // (results, flags, instructions) instead of the first page of letterhead.
        const docTitle = doc ? doc.title.slice(0, 80) : "";
        // Results that code checked against the report go first, so the coach never has to hunt for them.
        const flagged = doc?.insights ? outOfRange(doc.insights.results).slice(0, 15).map(resultLine).join("\n") : "";
        const docHead = `${docTitle}: ${flagged ? `Checked results outside their range:\n${flagged}\n` : ""}`;
        const docContextFor = (limit: number) =>
          doc?.extractedText ? `${docHead}${condenseDocumentText(doc.extractedText, Math.max(200, limit - docHead.length))}` : "";
        const angles = anglesForPrism(pose);

        // 1. Sarvam Prism
        const prismRes = await api.sarvamPrism({
          exercise: currentExercise,
          ...angles,
          userNote,
          documentContext: docContextFor(PRISM_DOC_CONTEXT_CHARS),
        });
        if (!sameSession()) return;
        if (!prismRes.ok) {
          setNotice({ kind: "error", text: `Form check failed: ${prismRes.error}` });
          return;
        }
        markProduct("prism", prismRes.mode, prismRes.reason, prismRes.latencyMs);
        const prismView: PrismView = {
          ...prismRes.data,
          mode: prismRes.mode,
          reason: prismRes.reason,
          latencyMs: prismRes.latencyMs,
          exercise: currentExercise,
          kneeAngle: angles.kneeAngle,
          backAngle: angles.backAngle,
          poseSource: pose?.source ?? "demo",
        };
        setPrism(prismView);
        setTranslation(null);

        // 2. Sarvam 105B
        const prismLabel = prismRes.mode === "live" ? "Sarvam Prism decision" : "Rule-based estimate (not a model decision)";
        const poseContext = `${describePose(pose)} ${prismLabel}: action ${prismRes.data.recommendedAction}, injury risk ${Math.round(
          prismRes.data.injuryRiskProb * 100
        )}%.`;
        const message =
          userNote ||
          (pose && pose.tracked
            ? pose.status === "good"
              ? `My ${currentExercise} form looks clean right now. Reinforce it briefly and suggest one Indian recovery food.`
              : `My ${currentExercise} form needs correcting: ${pose.formHint} Give one sharp correction and one Indian recovery food.`
            : `Give me a quick coaching tip and an Indian recovery food for ${currentExercise}.`);

        const chatRes = await api.sarvamChat({
          message,
          languageCode: lang.code,
          exercise: currentExercise,
          poseContext,
          documentContext: docContextFor(CHAT_DOC_CONTEXT_CHARS),
        });
        if (!sameSession()) return;
        let coachView: CoachView | null = null;
        if (chatRes.ok) {
          markProduct("sarvam105b", chatRes.mode, chatRes.reason, chatRes.latencyMs);
          coachView = {
            ...chatRes.data,
            mode: chatRes.mode,
            reason: chatRes.reason,
            latencyMs: chatRes.latencyMs,
            languageCode: lang.code,
          };
          setCoach(coachView);
        } else {
          setNotice({ kind: "error", text: `Coach reply failed: ${chatRes.error}` });
        }

        // Remember this evaluation so it can be saved with the session. Demo-figure checks are not the user's.
        if (pose?.source === "live") {
          const swapped =
            coachView && coachView.mode === "live" && coachView.swappedExercise && coachView.swappedExercise !== currentExercise
              ? coachView.swappedExercise
              : null;
          lastEvalRef.current = {
            exercise: currentExercise,
            swappedExercise: swapped,
            event: {
              exercise: currentExercise,
              kneeAngle: angles.kneeAngle,
              backAngle: angles.backAngle,
              injuryRisk: prismRes.data.injuryRiskProb,
              formScore: prismRes.data.formQualityScore,
              recommendedAction: prismRes.data.recommendedAction,
              actionProbabilities: prismRes.data.actionProbabilities,
              latencyMs: prismRes.latencyMs,
              mode: prismRes.mode,
            },
          };
        }

        // 3. Bulbul voice cue
        if (opts.autoSpeak !== false) {
          let cueText = "";
          if (coachView && coachView.mode === "live" && coachView.voiceCue) {
            cueText = coachView.voiceCue; // a real, personalised cue from 105B
          } else if (!userNote && pose && pose.tracked) {
            // No live coach: speak the on-device rule's own cue (native phrase when one truly matches).
            cueText = cueTextFor(pose.cueKey, lang.code);
          }
          // The language was changed while this was being worked out: it is shown, not spoken in the old one.
          if (cueText && languageRef.current.code === lang.code) await speak(cueText, lang.code);
          if (!sameSession()) return;
        }

        // Explain a preview once, in the server's own words.
        const previewReason = prismRes.mode === "preview" ? prismRes.reason : chatRes.ok && chatRes.mode === "preview" ? chatRes.reason : null;
        if (previewReason) setNotice({ kind: "preview", text: previewReason });
      } finally {
        evaluatingRef.current = false;
        setBusy({ evaluating: false });
        onUsageChangedRef.current?.();
      }

      if (opts.save && sameSession()) await saveSession();
    },
    [markProduct, saveSession, setBusy, speak, unlockVoice]
  );

  // --- automatic warnings -------------------------------------------------

  const prepareWarnings = useCallback(
    async (exercise: ExerciseName, code: string): Promise<void> => {
      loadClips(code);
      const key = linesKey(exercise, code);
      const isShown = () => languageRef.current.code === code && exerciseRef.current === exercise;
      const have = linesRef.current.get(key) ?? readSavedLines(exercise, code);
      if (have) {
        linesRef.current.set(key, have);
        setWarningSource({ state: "written", reason: null });
        return;
      }
      setWarningSource({ state: "writing", reason: null });
      if (linesPendingRef.current.has(key)) return;
      linesPendingRef.current.add(key);
      const res = await api.spotterLines(exercise, code);
      linesPendingRef.current.delete(key);
      const lines = res.ok && res.mode === "live" ? res.data.lines : null;
      if (res.ok && lines) {
        const { wordedBy } = res.data;
        linesRef.current.set(key, { lines, wordedBy });
        // An incomplete list is asked for again the next time the page is opened.
        if (wordedBy === "sarvam" && cuesFor(exercise).every((cue) => lines[cue])) try {
          window.localStorage.setItem(key, JSON.stringify(lines));
        } catch {
          // Storage is full or blocked: the sentences last until the page is closed.
        }
        if (!res.data.cached && wordedBy === "sarvam") markProduct("sarvam105b", "live", null, res.latencyMs);
      }
      onUsageChangedRef.current?.();
      if (isShown()) setWarningSource(lines ? { state: "written", reason: null } : { state: "ready-made", reason: res.ok ? res.reason : res.error });
    },
    [markProduct]
  );

  const writtenLine = useCallback((cueKey: CueKey): { text: string; wordedBy: api.WordedBy } | null => {
    const pose = poseRef.current;
    const code = languageRef.current.code;
    const written = pose ? linesRef.current.get(linesKey(pose.exercise, code)) : undefined;
    const ways = written?.lines[sharedCue(cueKey)];
    if (!written || !ways?.length) return null;
    // With neither a recording nor a free voice, every new sentence costs a Sarvam call and a second of waiting.
    const free = clipUrlFor(cueKey, code) !== null || hasFreeVoice(code);
    return { text: free ? ways[(waysRef.current.next[cueKey] ?? 0) % ways.length] : ways[0], wordedBy: written.wordedBy };
  }, []);

  const warningText = useCallback((cueKey: CueKey) => writtenLine(cueKey)?.text ?? cueTextFor(cueKey, languageRef.current.code), [writtenLine]);

  const warningWordedBy = useCallback((cueKey: CueKey) => writtenLine(cueKey)?.wordedBy ?? null, [writtenLine]);

  const sayCue = useCallback(
    (pose: PoseTelemetry) => {
      const { next, told } = waysRef.current;
      if (told.has(pose.cueKey)) next[pose.cueKey] = (next[pose.cueKey] ?? 0) + 1; // said again: in another way
      told.add(pose.cueKey);
      const code = languageRef.current.code;
      const line = writtenLine(pose.cueKey);
      speakAuto(line?.text ?? cueTextFor(pose.cueKey, code), code, { cueKey: pose.cueKey, wordedBy: line?.wordedBy });
    },
    [speakAuto, writtenLine]
  );

  const dropSet = useCallback(() => {
    setStatsRef.current = createSetStats(setStatsRef.current.exercise);
    formTallyRef.current = NO_FORM;
  }, []);

  const finishSet = useCallback(
    async (pose?: PoseTelemetry): Promise<void> => {
      if (pose?.source === "live") setStatsRef.current = stepSetStats(setStatsRef.current, pose, performance.now());
      const facts = setFacts(setStatsRef.current);
      dropSet();
      if (!facts) return;
      const code = languageRef.current.code;
      const gen = sessionGenRef.current;
      const res = await api.spotterSummary(facts, code);
      onUsageChangedRef.current?.();
      const summary = res.ok && res.mode === "live" ? res.data.summary : null;
      if (!res.ok || !summary || sessionGenRef.current !== gen) return;
      const { wordedBy } = res.data;
      if (wordedBy === "sarvam") markProduct("sarvam105b", "live", null, res.latencyMs);
      const say = () => {
        if (waitingSummaryRef.current === say) waitingSummaryRef.current = null;
        if (sessionGenRef.current !== gen || languageRef.current.code !== code || evaluatingRef.current || requestedSpeechPlaying()) return;
        speakAuto(summary, code, { wordedBy, summary: true });
      };
      if (!autoCueRef.current) return say();
      waitingSummaryRef.current = say; // let a warning finish first
      // Some voices never report their end.
      window.setTimeout(() => {
        if (waitingSummaryRef.current === say) say();
      }, LINE_MAX_MS);
    },
    [dropSet, markProduct, requestedSpeechPlaying, speakAuto]
  );

  /** Says what is wrong now, also while "Check my form" is still working. A sentence that has begun is not cut. */
  const correctForm = useCallback(
    (pose: PoseTelemetry) => {
      setStatsRef.current = countWarning(setStatsRef.current, pose.cueKey);
      const line = autoCueRef.current;
      if (line && Date.now() - line.startedAt < line.maxMs) {
        afterAutoCueRef.current = () => {
          const now = poseRef.current;
          if (needsCue(now) && (now.cueKey === pose.cueKey || now.faults.includes(pose.cueKey))) sayCue({ ...now, cueKey: pose.cueKey });
        };
        return;
      }
      sayCue(pose);
    },
    [sayCue]
  );

  // A new language takes over at once: the old sentence stops, and what is still wrong is said again in the new one.
  const spokenLanguageRef = useRef(languageCode);
  useEffect(() => {
    if (spokenLanguageRef.current === languageCode) return;
    spokenLanguageRef.current = languageCode;
    stopAudio();
    setVoiceCue(null);
    const now = poseRef.current;
    if (needsCue(now) && now.tracked) sayCue(now);
  }, [languageCode, sayCue, stopAudio]);

  // --- voice command (Saaras) ----------------------------------------------

  const sendVoiceCommand = useCallback(
    async (audio: Blob): Promise<void> => {
      const forUser = userRef.current?.id ?? null;
      const gen = sessionGenRef.current;
      const sameSession = () => sessionGenRef.current === gen && (userRef.current?.id ?? null) === forUser;
      setBusy({ voice: true });
      let transcript = "";
      try {
        const res = await api.sarvamStt(audio, languageRef.current.code);
        if (!sameSession()) return;
        if (!res.ok) {
          setNotice({ kind: "error", text: res.error });
          return;
        }
        markProduct("saaras", res.mode, res.reason, res.latencyMs);

        if (res.mode !== "live") {
          // Honest preview: nothing was transcribed, so no transcript is shown and no coaching is triggered.
          setVoiceCommand({ transcript: "", mode: "preview", model: null });
          setNotice({
            kind: "preview",
            text: res.reason ?? "Saaras speech-to-text is not connected, so your audio was not transcribed.",
          });
          return;
        }

        setVoiceCommand({ transcript: res.data.transcript, mode: "live", model: res.data.model });
        if (!res.data.transcript) {
          setNotice({ kind: "info", text: res.reason ?? "No clear speech was heard. Please try again." });
          return;
        }
        transcript = res.data.transcript;
      } finally {
        setBusy({ voice: false });
        onUsageChangedRef.current?.();
      }
      if (sameSession() && transcript) await evaluateForm({ userNote: transcript });
    },
    [evaluateForm, markProduct, setBusy]
  );

  /** A typed or tapped prompt. It is text, not speech, so Saaras is not involved and is not marked. */
  const quickCoachPrompt = useCallback(
    async (text: string): Promise<void> => {
      const prompt = text.trim();
      if (!prompt) return;
      setVoiceCommand(null);
      await evaluateForm({ userNote: prompt });
    },
    [evaluateForm]
  );

  // --- dictated log (Dictate) ----------------------------------------------

  const dictateLog = useCallback(
    async (audio: Blob): Promise<void> => {
      const forUser = userRef.current?.id ?? null;
      const gen = sessionGenRef.current;
      const sameSession = () => sessionGenRef.current === gen && (userRef.current?.id ?? null) === forUser;
      setBusy({ dictating: true });
      try {
        const res = await api.sarvamDictate(audio);
        if (!sameSession()) return;
        if (!res.ok) {
          setNotice({ kind: "error", text: res.error });
          return;
        }

        if (res.mode !== "live") {
          markProduct("dictate", "preview", res.reason, res.latencyMs);
          setNotice({
            kind: "preview",
            text: res.reason ?? "Sarvam Dictate is not connected, so your audio was not transcribed and nothing was logged.",
          });
          return;
        }

        // Credit the product that really did the work.
        if (res.data.engine === "saaras") {
          markProduct("saaras", "live", null, res.latencyMs);
          markProduct("dictate", "preview", res.reason ?? "Sarvam Dictate was unavailable; Saaras produced this transcript.", null);
        } else {
          markProduct("dictate", "live", res.reason, res.latencyMs);
        }

        const cleanText = res.data.cleanText;
        if (!cleanText) {
          setNotice({ kind: "info", text: res.reason ?? "No clear speech was heard, so nothing was logged." });
          return;
        }

        const lang = languageRef.current.code;
        const local: LogEntry = {
          id: `local-${++localIdRef.current}`,
          cleanText,
          languageCode: lang,
          mode: "live",
          createdAt: new Date().toISOString(),
          saved: false,
          typed: false,
        };

        if (!forUser || !userRef.current) {
          setLogs((prev) => [local, ...prev]);
          setNotice({ kind: "info", text: "Sign in to save this note to your account." });
          return;
        }

        const saved = await api.createLog({ cleanText, logType: "dictate", languageCode: lang, mode: "live" });
        if (!sameSession()) return;
        if (saved.ok) {
          setLogs((prev) => [toLogEntry(saved.data.log), ...prev]);
          setNotice({ kind: "info", text: "Log saved." });
        } else {
          setLogs((prev) => [local, ...prev]);
          setNotice({ kind: "error", text: `The log was transcribed but could not be saved: ${saved.error}` });
        }
      } finally {
        setBusy({ dictating: false });
        onUsageChangedRef.current?.();
      }
    },
    [markProduct, setBusy]
  );

  /**
   * Saves a note the user typed. No AI call: the words are stored as written. Resolves true when the
   * note is saved, so the caller knows it can clear the text box.
   */
  const addNote = useCallback(async (text: string): Promise<boolean> => {
    const cleanText = text.trim().slice(0, MAX_NOTE_CHARS);
    if (!cleanText) return false;
    const forUser = userRef.current?.id ?? null;
    const gen = sessionGenRef.current;
    if (!forUser) {
      setNotice({ kind: "info", text: "Sign in to save notes to your account." });
      return false;
    }
    const saved = await api.createLog({ cleanText, logType: TYPED_NOTE, languageCode: languageRef.current.code, mode: "live" });
    if (sessionGenRef.current !== gen || (userRef.current?.id ?? null) !== forUser) return false;
    if (!saved.ok) {
      setNotice({ kind: "error", text: `The note could not be saved: ${saved.error}` });
      return false;
    }
    setLogs((prev) => [toLogEntry(saved.data.log), ...prev]);
    setNotice({ kind: "info", text: "Note saved." });
    return true;
  }, []);

  // --- document scan (Document AI) -----------------------------------------

  const scanDocument = useCallback(
    async (input: ScanInput): Promise<void> => {
      const forUser = userRef.current?.id ?? null;
      const scanLang = languageRef.current.code;
      const seq = ++scanSeqRef.current;
      const gen = sessionGenRef.current;
      const isStale = () => scanSeqRef.current !== seq || sessionGenRef.current !== gen || (userRef.current?.id ?? null) !== forUser;

      setBusy({ scanning: true });
      try {
        const res = await api.sarvamDocumentUpload(input.file);
        if (isStale()) return;
        if (!res.ok) {
          setNotice({ kind: "error", text: res.error });
          return;
        }
        markProduct("docai", res.mode, res.reason, res.latencyMs);

        const docType = input.docType ?? "blood_report";
        const isLabReport = docType !== "food_label" && (docType === "blood_report" || looksLikeLabReport(res.data.extractedText));
        let view: DocumentView = {
          ...res.data,
          mode: res.mode,
          reason: res.reason,
          docType,
          detectedLabReport: isLabReport,
          languageCode: scanLang,
          saved: false,
          syncedToProfile: false,
          insightsState: "none",
          insights: null,
          insightsNote: null,
        };

        if (!res.data.extractedText) {
          // Nothing was read. Keep any earlier document as the active context and say why.
          setNotice({ kind: res.mode === "preview" ? "preview" : "info", text: res.reason ?? "No text could be read from this document." });
          return;
        }
        const notes: string[] = [];
        let kind: CoachNotice["kind"] = res.mode === "preview" ? "preview" : "info";
        if (res.mode === "preview" && res.reason) notes.push(res.reason);

        // Lab reports get checked against their printed ranges; food labels never trigger the lab pipeline.
        if (res.mode === "live" && isLabReport) {
          view = { ...view, insightsState: "loading" };
          setDocument(view);
          const insightsRes = await api.sarvamInsights(res.data.extractedText, scanLang);
          if (isStale()) return;
          if (insightsRes.ok && insightsRes.mode === "live" && insightsRes.data.results.length > 0) {
            view = { ...view, insightsState: "ready", insights: insightsRes.data, insightsNote: insightsRes.reason };
          } else {
            const why = insightsRes.ok ? insightsRes.reason : insightsRes.error;
            view = { ...view, insightsState: "unavailable", insightsNote: why ?? "The results could not be checked this time." };
          }
        }
        if (isStale()) return;
        setDocument(view);
        const record = scanRecordFields(view.insights);

        // Persist to the user's scan history (only if still signed in as the same account).
        if (forUser && userRef.current?.id === forUser) {
          const saved = await api.createScan({
            title: res.data.title,
            extractedText: res.data.extractedText,
            docType,
            redFlags: record.redFlags.length ? record.redFlags : res.data.redFlags,
            guidance: record.guidance.length ? record.guidance : res.data.guidance,
            insights: view.insights,
            languageCode: scanLang,
            mode: res.mode,
          });
          if (isStale()) return;
          if (saved.ok) {
            view = { ...view, saved: true, scanId: saved.data.scan.id };
            setScans((prev) => [saved.data.scan, ...prev]);
            notes.push("Scan saved to your history.");
          } else {
            kind = "error";
            notes.push(`The scan could not be saved: ${saved.error}`);
          }
        } else {
          notes.push("Sign in to keep this scan.");
        }

        // Optional sync into the profile's physio note: only a real, live-parsed upload of the user's own file.
        if (input.syncToProfile) {
          const update = updateProfileRef.current;
          if (res.mode !== "live") {
            notes.push("Not synced to your profile: only a document that was really parsed can become your physio note.");
          } else if (!userRef.current || !update) {
            notes.push("Not synced to your profile: sign in first.");
          } else {
            const synced = await update({ activePhysioNote: res.data.extractedText.slice(0, 2000) });
            if (synced.ok) {
              view = { ...view, syncedToProfile: true };
              notes.push(
                res.data.extractedText.length > 2000
                  ? "Synced to your profile's physio note (first 2000 characters)."
                  : "Synced to your profile's physio note."
              );
            } else {
              kind = "error";
              notes.push(`Could not sync to your profile: ${synced.error}`);
            }
          }
        }

        if (isStale()) return;
        setDocument(view);
        if (notes.length) setNotice({ kind, text: notes.join(" ") });
      } finally {
        setBusy({ scanning: false });
        onUsageChangedRef.current?.();
      }
    },
    [markProduct, setBusy]
  );

  const clearDocument = useCallback(() => setDocument(null), []);

  /** Closes the open report only if it is this saved scan (checked at the time it runs, not when it was asked). */
  const closeScan = useCallback((id: string) => setDocument((prev) => (prev?.scanId === id ? null : prev)), []);

  /** Shows a saved scan again from what was stored. Nothing is uploaded and no AI call is made. */
  const openScan = useCallback((scan: DocumentScan) => {
    const full = scan.insights;
    const rebuilt = full ? null : insightsFromRecord(scan.redFlags, scan.guidance);
    const insights = full ?? rebuilt;
    setDocument({
      title: scan.title,
      extractedText: scan.extractedText,
      // A lab report shows its results on the dashboard; the summary lines would only repeat them.
      redFlags: insights ? [] : scan.redFlags,
      guidance: insights ? [] : scan.guidance,
      parsed: scan.mode === "live",
      source: "upload",
      jobId: null,
      mode: scan.mode,
      reason: scan.textUnreadable ? "The text of this scan is saved but cannot be read right now." : null,
      docType: scan.docType,
      detectedLabReport:
        scan.docType === "blood_report" || Boolean(insights) || (scan.docType !== "food_label" && looksLikeLabReport(scan.extractedText)),
      languageCode: scan.languageCode || languageRef.current.code,
      saved: true,
      syncedToProfile: false,
      insightsState: insights ? "ready" : "none",
      insights,
      insightsNote: rebuilt ? "This scan was saved before full results were kept, so only its out-of-range results are shown." : null,
      scanId: scan.id,
      savedAt: scan.createdAt,
    });
  }, []);

  // --- translate (Mayura) ---------------------------------------------------

  const translateReply = useCallback(
    async (targetLanguageCode?: string): Promise<void> => {
      unlockVoice();
      const reply = coachRef.current;
      if (!reply || !reply.reply) {
        setNotice({ kind: "info", text: "There is no coach reply to translate yet. Run a form check first." });
        return;
      }
      const forUser = userRef.current?.id ?? null;
      const gen = sessionGenRef.current;
      const sameSession = () => sessionGenRef.current === gen && (userRef.current?.id ?? null) === forUser;
      const target = targetLanguageCode ?? languageRef.current.code;
      // A live reply is in the language it was requested in. The server's preview tip is always English.
      const source = reply.mode === "live" ? reply.languageCode : "en-IN";

      if (source === target) {
        setTranslation(null);
        await speak(reply.reply, target);
        return;
      }

      setBusy({ translating: true });
      try {
        const res = await api.sarvamTranslate({ text: reply.reply, sourceLanguageCode: source, targetLanguageCode: target });
        if (!sameSession()) return;
        if (!res.ok) {
          setNotice({ kind: "error", text: res.error });
          return;
        }
        markProduct("mayura", res.mode, res.reason, res.latencyMs);
        if (!res.data.translated) {
          setTranslation(null);
          setNotice({ kind: "preview", text: res.reason ?? "The text was not translated." });
          return;
        }
        setTranslation({ text: res.data.translatedText, targetLanguageCode: target, mode: res.mode, translated: true });
        await speak(res.data.translatedText, target);
      } finally {
        setBusy({ translating: false });
        onUsageChangedRef.current?.();
      }
    },
    [markProduct, setBusy, speak, unlockVoice]
  );

  // --- parents' check-in (105B + Bulbul) ------------------------------------

  const parentsCheckIn = useCallback(async (): Promise<void> => {
    unlockVoice();
    const forUser = userRef.current?.id ?? null;
    const gen = sessionGenRef.current;
    const sameSession = () => sessionGenRef.current === gen && (userRef.current?.id ?? null) === forUser;
    const lang = languageRef.current;
    setBusy({ parents: true });
    try {
      const res = await api.sarvamChat({
        persona: "parents",
        languageCode: lang.code,
        message: `Greet an older Indian parent warmly in ${lang.name}, encourage a gentle 15-minute walk, remind them to drink water, and ask how their knees feel today.`,
      });
      if (!sameSession()) return;
      if (!res.ok) {
        setNotice({ kind: "error", text: res.error });
        return;
      }
      markProduct("sarvam105b", res.mode, res.reason, res.latencyMs);
      if (!res.data.reply) {
        setNotice({ kind: "info", text: res.reason ?? "No check-in message was returned." });
        return;
      }
      setParentsMessage({ text: res.data.reply, mode: res.mode });
      if (res.mode === "live") {
        await speak(res.data.reply, lang.code);
      } else {
        // The preview tip is a fixed English sentence, so it is shown but not read out as if it were a real call.
        setNotice({ kind: "preview", text: res.reason ?? "This is a preview message, not a real Sarvam reply." });
      }
    } finally {
      setBusy({ parents: false });
      onUsageChangedRef.current?.();
    }
  }, [markProduct, setBusy, speak, unlockVoice]);

  const clearNotice = useCallback(() => setNotice(null), []);

  const liveCount = SARVAM_PRODUCTS.filter((p) => products[p.id].state === "live").length;

  return {
    products,
    liveCount,
    reps,
    prism,
    coach,
    voiceCue,
    voiceCommand,
    document,
    translation,
    parentsMessage,
    logs,
    sessions,
    stats,
    scans,
    health,
    busy,
    notice,
    trackPose,
    evaluateForm,
    sendVoiceCommand,
    quickCoachPrompt,
    dictateLog,
    addNote,
    scanDocument,
    translateReply,
    parentsCheckIn,
    replayCue,
    sayRep,
    stopAutoCue,
    clearAutoCue,
    correctForm,
    warningSource,
    prepareWarnings,
    warningText,
    warningWordedBy,
    unlockVoice,
    finishSet,
    dropSet,
    saveSession,
    unsavedSets,
    retryUnsavedSets,
    discardUnsavedSets,
    logManualSets,
    loadHistory,
    clearDocument,
    openScan,
    closeScan,
    clearNotice,
  };
}
