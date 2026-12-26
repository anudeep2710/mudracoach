// Pure rep-counter state machine. `updateRepCounter(state, input)` returns the next state
// and never touches the clock: the caller passes the frame timestamp in.

import type { PoseMetrics } from "./angles";
import type { ExerciseName, FormStatus } from "./rules";

/** Squat: a rep starts below this knee angle... */
export const SQUAT_DOWN_KNEE = 115;
/** ...and is counted when the knee straightens past this. */
export const SQUAT_UP_KNEE = 155;
// Note: SQUAT_DOWN_KNEE is deliberately shallower than the injury-protected depth limit in
// rules.ts (95 degrees), so a user with a flagged knee can still complete countable reps.

export const PUSHUP_DOWN_ELBOW = 100;
export const PUSHUP_UP_ELBOW = 150;
/** Elbow angles only count as pushup movement while the body is roughly horizontal. */
export const PUSHUP_MAX_INCLINATION = 45;

/** Surya Namaskar: one round = standing -> down on the floor (plank / dog) -> standing again. */
export const SURYA_STAND_INCLINATION = 70;
export const SURYA_STAND_MAX_LEAN = 25;
export const SURYA_FLOOR_INCLINATION = 35;

/** Desk posture: the hold streak survives this long in bad posture before it resets. */
export const HOLD_GRACE_MS = 1500;
/** Longest gap between frames that still counts as held time (covers a hidden tab). */
export const HOLD_MAX_FRAME_GAP_MS = 1000;

/**
 * A rep counts only when its lower part lasted at least this long. A real rep spends far longer than this
 * below the "down" angle (a very fast one-second squat spends about 0.6 s there), while a joint that is
 * hidden for a few frames and read at a wrong angle is back within a fraction of that.
 */
export const MIN_REP_DOWN_MS = 350;

export type RepPhase = "up" | "down";

export interface RepSnapshot {
  /** Deepest primary angle reached in the rep (knee for squat, elbow for pushup). */
  bottomAngle: number | null;
  /** Lowest back uprightness seen during the rep. */
  minBackAngle: number | null;
  atMs: number;
}

export interface RepCounterState {
  exercise: ExerciseName;
  reps: number;
  phase: RepPhase;
  /** Current good-posture streak (Desk Posture only). */
  holdMs: number;
  bestHoldMs: number;
  lastTimestampMs: number | null;
  badSinceMs: number | null;
  /** When the rep in progress went below its "down" mark; null while up. */
  downSinceMs: number | null;
  /** Running extremes of the rep in progress. */
  currentBottom: number | null;
  currentMinBack: number | null;
  /** The most recently completed rep, or null before the first one. */
  lastRep: RepSnapshot | null;
}

export interface RepCounterInput {
  metrics: PoseMetrics;
  status: FormStatus;
  /** False when the joints were not visible: such frames never move the counter. */
  measurable: boolean;
  nowMs: number;
}

export function createRepCounter(exercise: ExerciseName): RepCounterState {
  return {
    exercise,
    reps: 0,
    phase: "up",
    holdMs: 0,
    bestHoldMs: 0,
    lastTimestampMs: null,
    badSinceMs: null,
    downSinceMs: null,
    currentBottom: null,
    currentMinBack: null,
    lastRep: null,
  };
}

/** True when the rep in progress has been down long enough to be a real movement, not a flicker. */
function longEnough(state: RepCounterState, nowMs: number): boolean {
  return state.downSinceMs !== null && nowMs - state.downSinceMs >= MIN_REP_DOWN_MS;
}

export function holdSeconds(state: RepCounterState): number {
  return Math.floor(state.holdMs / 1000);
}

function minOf(a: number | null, b: number | null): number | null {
  if (a === null) return b;
  if (b === null) return a;
  return Math.min(a, b);
}

/** Shared down/up counter: `value` below `down` starts a rep, above `up` completes it. */
function stepDownUp(
  state: RepCounterState,
  value: number | null,
  backAngle: number | null,
  down: number,
  up: number,
  nowMs: number
): RepCounterState {
  if (value === null) return state;

  if (state.phase === "up") {
    if (value < down) return { ...state, phase: "down", downSinceMs: nowMs, currentBottom: value, currentMinBack: backAngle };
    return state;
  }

  // phase === "down"
  if (value > up) {
    // Back up too soon to have been a rep: drop it without counting.
    if (!longEnough(state, nowMs)) return { ...state, phase: "up", downSinceMs: null, currentBottom: null, currentMinBack: null };
    return {
      ...state,
      phase: "up",
      reps: state.reps + 1,
      lastRep: { bottomAngle: state.currentBottom, minBackAngle: state.currentMinBack, atMs: nowMs },
      downSinceMs: null,
      currentBottom: null,
      currentMinBack: null,
    };
  }
  return {
    ...state,
    currentBottom: minOf(state.currentBottom, value),
    currentMinBack: minOf(state.currentMinBack, backAngle),
  };
}

function stepSurya(state: RepCounterState, m: PoseMetrics, nowMs: number): RepCounterState {
  if (m.bodyInclination === null) return state;

  // "down" here means: has been on the floor since last standing.
  if (state.phase === "up") {
    if (m.bodyInclination < SURYA_FLOOR_INCLINATION) return { ...state, phase: "down", downSinceMs: nowMs };
    return state;
  }
  const standing =
    m.bodyInclination > SURYA_STAND_INCLINATION && m.torsoLean !== null && m.torsoLean < SURYA_STAND_MAX_LEAN;
  if (standing) {
    if (!longEnough(state, nowMs)) return { ...state, phase: "up", downSinceMs: null };
    return {
      ...state,
      phase: "up",
      reps: state.reps + 1,
      downSinceMs: null,
      lastRep: { bottomAngle: null, minBackAngle: null, atMs: nowMs },
    };
  }
  return state;
}

function stepHold(state: RepCounterState, input: RepCounterInput): RepCounterState {
  const { nowMs } = input;
  const dt =
    state.lastTimestampMs === null ? 0 : Math.min(HOLD_MAX_FRAME_GAP_MS, Math.max(0, nowMs - state.lastTimestampMs));

  if (input.measurable && input.status === "good") {
    const holdMs = state.holdMs + dt;
    return { ...state, holdMs, bestHoldMs: Math.max(state.bestHoldMs, holdMs), badSinceMs: null };
  }

  const badSinceMs = state.badSinceMs ?? nowMs;
  if (nowMs - badSinceMs > HOLD_GRACE_MS) return { ...state, holdMs: 0, badSinceMs };
  return { ...state, badSinceMs };
}

/** Advances the counter by one frame. Returns the same object when nothing changed. */
export function updateRepCounter(state: RepCounterState, input: RepCounterInput): RepCounterState {
  let next = state;

  if (state.exercise === "Desk Posture") {
    next = stepHold(state, input);
  } else if (input.measurable) {
    const m = input.metrics;
    switch (state.exercise) {
      case "Squat":
        next = stepDownUp(state, m.kneeAngle, m.backAngle, SQUAT_DOWN_KNEE, SQUAT_UP_KNEE, input.nowMs);
        break;
      case "Pushup": {
        const horizontal = m.bodyInclination !== null && m.bodyInclination <= PUSHUP_MAX_INCLINATION;
        // Standing up mid-rep abandons the rep instead of counting it.
        if (!horizontal) next = state.phase === "down" ? { ...state, phase: "up", downSinceMs: null, currentBottom: null, currentMinBack: null } : state;
        else next = stepDownUp(state, m.elbowAngle, m.backAngle, PUSHUP_DOWN_ELBOW, PUSHUP_UP_ELBOW, input.nowMs);
        break;
      }
      case "Surya Namaskar":
        next = stepSurya(state, m, input.nowMs);
        break;
    }
  }

  if (next.lastTimestampMs === input.nowMs) return next;
  return { ...next, lastTimestampMs: input.nowMs };
}
