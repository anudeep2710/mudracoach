// What went wrong in the set so far, counted on the device. Pure: the caller passes the frame time in.

import { cuesFor, faultValue, isWorse, sharedCue, SUMMARY_FAULTS, type SetSummaryInput } from "@/lib/coachLines";
import type { CueKey, ExerciseName } from "./rules";
import type { PoseTelemetry } from "./telemetry";

/** A mistake counts in a rep when it was there for at least this long in total. */
const IN_REP_MS = 250;
/** Longest gap between two frames that still counts (a hidden tab). */
const MAX_GAP_MS = 500;
/** Too short to say anything about. */
const MIN_REPS = 3;
const MIN_DESK_SECONDS = 20;
/** Praise needs the form to have been judged for this share of the set: from the front, squats are only counted. */
const JUDGED_SHARE = 0.7;

type PerCue = Partial<Record<CueKey, number>>;

export interface SetStats {
  exercise: ExerciseName;
  reps: number;
  /** Time the form could be judged, and time the camera was on. */
  watchedMs: number;
  liveMs: number;
  lastMs: number | null;
  /** Time each mistake was seen: in this rep, and in the whole set. */
  inRepMs: PerCue;
  totalMs: PerCue;
  badReps: PerCue;
  worst: PerCue;
}

export function createSetStats(exercise: ExerciseName): SetStats {
  return { exercise, reps: 0, watchedMs: 0, liveMs: 0, lastMs: null, inRepMs: {}, totalMs: {}, badReps: {}, worst: {} };
}

export function stepSetStats(state: SetStats, pose: PoseTelemetry, nowMs: number): SetStats {
  const base = state.exercise === pose.exercise && pose.reps >= state.reps ? state : createSetStats(pose.exercise);
  const dt = base.lastMs === null ? 0 : Math.min(MAX_GAP_MS, Math.max(0, nowMs - base.lastMs));
  const next: SetStats = { ...base, lastMs: nowMs, reps: pose.reps, watchedMs: base.watchedMs + (pose.tracked ? dt : 0), liveMs: base.liveMs + dt };
  const seen = pose.tracked ? [...new Set(pose.faults.map(sharedCue))] : [];
  if (seen.length > 0) {
    next.inRepMs = { ...base.inRepMs };
    next.totalMs = { ...base.totalMs };
    next.worst = { ...base.worst };
    for (const raw of pose.faults) {
      const key = sharedCue(raw);
      const value = faultValue(raw, pose);
      if (value !== null && isWorse(key, value, next.worst[key] ?? value)) next.worst[key] = value;
      else if (value !== null) next.worst[key] ??= value;
    }
    for (const key of seen) {
      next.inRepMs[key] = (next.inRepMs[key] ?? 0) + dt;
      next.totalMs[key] = (next.totalMs[key] ?? 0) + dt;
    }
  }
  if (pose.reps > base.reps) {
    next.badReps = { ...base.badReps };
    for (const [key, ms] of Object.entries(next.inRepMs) as [CueKey, number][]) if (ms >= IN_REP_MS) next.badReps[key] = (next.badReps[key] ?? 0) + 1;
    next.inRepMs = {};
  }
  return next;
}

/**
 * A mistake the user was warned about always counts, also when it was too short for the five readings a second
 * this is fed with. Otherwise the summary could praise a set in which warnings were spoken.
 */
export function countWarning(state: SetStats, cueKey: CueKey): SetStats {
  const key = sharedCue(cueKey);
  if (!cuesFor(state.exercise).includes(key)) return state;
  const atLeast = (seen: PerCue, ms: number) => ({ ...seen, [key]: Math.max(ms, seen[key] ?? 0) });
  return { ...state, inRepMs: atLeast(state.inRepMs, IN_REP_MS), totalMs: atLeast(state.totalMs, 2000) };
}

/** The set as facts for the summary, or null when there was too little of it. */
export function setFacts(state: SetStats): SetSummaryInput | null {
  const desk = state.exercise === "Desk Posture";
  const count = desk ? Math.round(state.watchedMs / 1000) : state.reps;
  if (count < (desk ? MIN_DESK_SECONDS : MIN_REPS)) return null;
  // A mistake after the last counted rep still belongs to the set.
  const late = Object.entries(state.inRepMs).filter(([, ms]) => ms >= IN_REP_MS).map(([key]) => [key, 1]);
  const counted = Object.entries(desk ? state.totalMs : { ...Object.fromEntries(late), ...state.badReps }) as [CueKey, number][];
  const faults = counted
    .map(([cueKey, n]) => ({ cueKey, count: Math.min(count, desk ? Math.round(n / 1000) : n), worst: state.worst[cueKey] === undefined ? null : Math.round(state.worst[cueKey]) }))
    .filter((f) => f.count >= (desk ? 2 : 1))
    .sort((a, b) => b.count - a.count)
    .slice(0, SUMMARY_FAULTS);
  if (faults.length === 0 && state.watchedMs < state.liveMs * JUDGED_SHARE) return null;
  return { exercise: state.exercise, count, faults };
}
