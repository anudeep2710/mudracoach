// Pure rep-counter state machine. `updateRepCounter(state, input)` returns the next state
// and never touches the clock: the caller passes the frame timestamp in.

import type { PoseMetrics } from "./angles";
import type { ExerciseName, FormStatus } from "./rules";

// Squat. The hips lead the count: they go down and come back up in every squat, from any camera angle, and they
// stay in the picture. The knee angle alone is not enough. It is only true side-on, and the pose model invents
// it when the legs are outside the picture, which used to count reps for someone sitting still.
/** Side-on, a rep starts below this knee angle... */
export const SQUAT_DOWN_KNEE = 115;
/** ...once the hips have dropped by this share of the torso length (a leg is about 1.6 torsos long). */
export const SQUAT_DOWN_HIP = 0.2;
/** A hip drop this large starts a rep whatever the knee angle reads. */
export const SQUAT_DOWN_HIP_ANY_VIEW = 0.35;
/** Standing needs a leg straighter than this... */
export const SQUAT_UP_KNEE = 155;
/** ...a leg this many times the torso length, which someone seated never has... */
export const STAND_LEG_TO_TORSO = 1.3;
/** ...and, to finish a rep, hips back within this share of the torso length from where they started. */
export const SQUAT_UP_HIP = 0.25;
/** ...or, after a deep squat, with all but this share of the depth recovered. */
export const SQUAT_UP_REST = 0.35;
/** Standing must be held this long before a rep can start. */
export const STAND_HOLD_MS = 200;
/** Standing still this long somewhere else means the user moved: that is the new start, and nothing counts. */
export const STAND_MOVED_MS = 1000;
/** A torso this much longer or shorter in the picture means the user or the phone moved. */
export const STAND_SCALE_TOLERANCE = 0.25;
/** A torso this many times longer means the user walked up to the phone. A deep lean towards it stays below 1.8. */
export const WALKED_UP_SCALE = 2;
/** The hips are still when they stay within this share of the torso length... */
export const STILL_BAND = 0.15;
/** ...for this long. Seen at an angle, someone squatting can look like someone standing, except that they move. */
export const STILL_MS = 250;
/** With the hips out of sight for longer than this, the rep in progress is dropped. */
export const HIPS_LOST_MS = 1000;
/** How fast the standing position follows someone who is still stepping into place. */
const STAND_SETTLE_MS = 800;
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

/** Where the hips are when the user stands, and how long the torso looks from there. */
export interface Stance {
  hipY: number;
  torso: number;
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
  /** Squat: the standing position reps are measured from. Null until the user has been seen standing. */
  stance: Stance | null;
  standingSinceMs: number | null;
  /** Squat: the height the hips have stayed near, and since when. */
  stillHipY: number | null;
  stillSinceMs: number;
  hipsSeenMs: number | null;
  /** Squat: lowest the hips went in this rep, and lowest while the knee angle could be trusted. */
  lowestHip: number | null;
  lowestMeasuredHip: number | null;
}

export interface RepCounterInput {
  metrics: PoseMetrics;
  status: FormStatus;
  /** False when the joints could not be measured. Such frames never move the counter, except the squat's hips. */
  measurable: boolean;
  /** Desk posture: bad posture shorter than this pauses the hold but does not end it. */
  graceMs?: number;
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
    stance: null,
    standingSinceMs: null,
    stillHipY: null,
    stillSinceMs: 0,
    hipsSeenMs: null,
    lowestHip: null,
    lowestMeasuredHip: null,
  };
}

/** Back to zero for the next set. The user has not moved, so where they stand is kept and their next rep counts. */
export function restartCount(state: RepCounterState): RepCounterState {
  const { stance, standingSinceMs, hipsSeenMs, lastTimestampMs } = state;
  return { ...createRepCounter(state.exercise), stance, standingSinceMs, hipsSeenMs, lastTimestampMs };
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

const NO_REP = { phase: "up", downSinceMs: null, currentBottom: null, currentMinBack: null, lowestHip: null, lowestMeasuredHip: null } as const;

function stepSquat(state: RepCounterState, input: RepCounterInput): RepCounterState {
  const { metrics: m, nowMs, measurable } = input;
  if (m.hipY === null) {
    const lost = state.hipsSeenMs === null || nowMs - state.hipsSeenMs > HIPS_LOST_MS;
    return lost && state.stance ? { ...state, ...NO_REP, stance: null, standingSinceMs: null } : state;
  }

  const here: Stance | null =
    m.legDrop !== null && m.torsoLength !== null && m.legDrop >= m.torsoLength * STAND_LEG_TO_TORSO && m.kneeAngle !== null && m.kneeAngle > SQUAT_UP_KNEE
      ? { hipY: m.hipY, torso: m.torsoLength }
      : null;
  const standingSinceMs = here === null ? null : state.standingSinceMs ?? nowMs;
  const stoodMs = standingSinceMs === null ? 0 : nowMs - standingSinceMs;
  const moved = state.stillHipY === null || (state.stance !== null && Math.abs(m.hipY - state.stillHipY) > STILL_BAND * state.stance.torso);
  const stillSinceMs = moved ? nowMs : state.stillSinceMs;
  const still = nowMs - stillSinceMs >= STILL_MS;
  const next: RepCounterState = { ...state, standingSinceMs, hipsSeenMs: nowMs, stillHipY: moved ? m.hipY : state.stillHipY, stillSinceMs };
  const { stance } = state;

  if (!stance) return here && stoodMs >= STAND_HOLD_MS ? { ...next, stance: here } : next;

  const drop = (m.hipY - stance.hipY) / stance.torso;
  const sameSpot = here !== null && Math.abs(here.torso / stance.torso - 1) <= STAND_SCALE_TOLERANCE;

  if (state.phase === "up") {
    if (drop >= SQUAT_DOWN_HIP_ANY_VIEW || (drop >= SQUAT_DOWN_HIP && measurable && m.kneeAngle !== null && m.kneeAngle < SQUAT_DOWN_KNEE)) {
      return {
        ...next,
        phase: "down",
        downSinceMs: nowMs,
        currentBottom: measurable ? m.kneeAngle : null,
        currentMinBack: measurable ? m.backAngle : null,
        lowestHip: m.hipY,
        lowestMeasuredHip: measurable ? m.hipY : null,
      };
    }
    // The standing height never follows hips on their way down, or a slow squat would pull it along and be lost.
    if (!here || stoodMs < STAND_HOLD_MS || (!still && here.hipY > stance.hipY)) return next;
    if (!sameSpot) return { ...next, stance: here };
    const dt = Math.min(HOLD_MAX_FRAME_GAP_MS, Math.max(0, nowMs - (state.lastTimestampMs ?? nowMs)));
    const share = Math.min(1, dt / STAND_SETTLE_MS);
    return { ...next, stance: { hipY: stance.hipY + (here.hipY - stance.hipY) * share, torso: stance.torso + (here.torso - stance.torso) * share } };
  }

  // phase === "down"
  if (m.torsoLength !== null && m.torsoLength > stance.torso * WALKED_UP_SCALE) return { ...next, ...NO_REP, stance: null };
  const deepest = (Math.max(state.lowestHip ?? m.hipY, m.hipY) - stance.hipY) / stance.torso;
  if (here && sameSpot && drop < Math.max(SQUAT_UP_HIP, deepest * SQUAT_UP_REST)) {
    if (!longEnough(state, nowMs)) return { ...next, ...NO_REP };
    // The knee angle at the bottom is only known if the bottom itself was measured.
    const measured = state.lowestHip !== null && state.lowestMeasuredHip !== null && (state.lowestHip - state.lowestMeasuredHip) / stance.torso < 0.15;
    return {
      ...next,
      ...NO_REP,
      reps: state.reps + 1,
      lastRep: { bottomAngle: measured ? state.currentBottom : null, minBackAngle: measured ? state.currentMinBack : null, atMs: nowMs },
    };
  }
  if (here && Math.min(stoodMs, nowMs - stillSinceMs) >= STAND_MOVED_MS) return { ...next, ...NO_REP, stance: here };
  return {
    ...next,
    currentBottom: measurable ? minOf(state.currentBottom, m.kneeAngle) : state.currentBottom,
    currentMinBack: measurable ? minOf(state.currentMinBack, m.backAngle) : state.currentMinBack,
    lowestHip: Math.max(state.lowestHip ?? m.hipY, m.hipY),
    lowestMeasuredHip: measurable ? Math.max(state.lowestMeasuredHip ?? m.hipY, m.hipY) : state.lowestMeasuredHip,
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
  if (nowMs - badSinceMs > (input.graceMs ?? HOLD_GRACE_MS)) return { ...state, holdMs: 0, badSinceMs };
  return { ...state, badSinceMs };
}

/** Advances the counter by one frame. Returns the same object when nothing changed. */
export function updateRepCounter(state: RepCounterState, input: RepCounterInput): RepCounterState {
  let next = state;

  if (state.exercise === "Desk Posture") {
    next = stepHold(state, input);
  } else if (state.exercise === "Squat") {
    // Counted from any side, also while the form itself cannot be judged.
    next = stepSquat(state, input);
  } else if (input.measurable) {
    const m = input.metrics;
    switch (state.exercise) {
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
