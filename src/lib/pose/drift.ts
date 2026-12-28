// When to warn, and when a warning has done its job. Pure: the caller passes the frame time in, so the same
// frames always give the same answer.

import type { CueKey, ExerciseName } from "./rules";

/** In a movement the fault is often there only at the bottom of a rep, so a quarter of a second is enough. */
export const MOVING_SUSTAIN_MS = 250;
export const DESK_SUSTAIN_MS = 500;
/** At a desk these are ordinary for a moment: reading a key, answering someone. */
const PATIENT_MS: Partial<Record<CueKey, number>> = { desk_looking_down: 3000, desk_head_turned: 2000 };

export function sustainMsFor(exercise: ExerciseName, cueKey: CueKey): number {
  return PATIENT_MS[cueKey] ?? (exercise === "Desk Posture" ? DESK_SUSTAIN_MS : MOVING_SUSTAIN_MS);
}

/** The same mistake is repeated after this long; while it is never put right, the gap doubles, up to four times. */
export const REPEAT_MS = 4000;
/** A different mistake may follow this soon. */
export const NEXT_CUE_GAP_MS = 1500;
/** At a desk, bad form that keeps changing is named this much later than one steady mistake. */
const MIXED_SPELL_MS = 700;
/** The mistake named must have been there for this long, so a single odd frame is never named. */
const SETTLE_MS = 100;
/** Good form shorter than this is one odd frame, not a correction. */
const GOOD_BLIP_MS = 150;
/** Good form held this long ends a correction. */
export const RECOVERED_MS = 500;
/** Out of view (or facing the wrong way) this long, the user is told what to change, at most twice in a row. */
export const BLIND_MS = 2500;
const BLIND_REPEAT_MS = 15_000;
const BLIND_MAX = 2;

export interface DriftState {
  /** When the current run of bad form began; null while form is good or cannot be measured. */
  badSinceMs: number | null;
  goodSinceMs: number | null;
  blindSinceMs: number | null;
  blindTold: number;
  /** The mistakes seen now, and since when. */
  seen: Partial<Record<CueKey, number>>;
  lastFireMs: number | null;
  /** When each mistake was last named, and how often since form was last good. */
  told: Partial<Record<CueKey, { atMs: number; times: number }>>;
  /** True from a warning until form is good again. */
  correcting: boolean;
}

export interface DriftInput {
  /** False when the form could not be judged in this frame. */
  measurable: boolean;
  /** True when form was judged and was not good. */
  bad: boolean;
  cueKey: CueKey;
  /** Every mistake in this frame, the worst first. Missing means just `cueKey`. */
  faults?: readonly CueKey[];
  exercise: ExerciseName;
  nowMs: number;
}

export interface DriftStep {
  state: DriftState;
  /** Speak a warning now. */
  fire: boolean;
  /** What to warn about, when `fire` is true. */
  cueKey?: CueKey;
  /** Form is good again after a warning. */
  recovered: boolean;
}

export function createDriftState(): DriftState {
  return { badSinceMs: null, goodSinceMs: null, blindSinceMs: null, blindTold: 0, seen: {}, lastFireMs: null, told: {}, correcting: false };
}

export function stepDrift(state: DriftState, input: DriftInput): DriftStep {
  const { nowMs, cueKey } = input;
  const quiet = (next: DriftState): DriftStep => ({ state: next, fire: false, recovered: false });

  if (!input.measurable) {
    const blindSinceMs = state.blindSinceMs ?? nowMs;
    const next = { ...state, blindSinceMs, badSinceMs: null, goodSinceMs: null, seen: {} };
    const gap = state.blindTold === 0 ? NEXT_CUE_GAP_MS : BLIND_REPEAT_MS;
    const due = nowMs - blindSinceMs >= BLIND_MS && state.blindTold < BLIND_MAX && (state.lastFireMs === null || nowMs - state.lastFireMs >= gap);
    if (!due) return quiet(next);
    return { state: { ...next, blindTold: state.blindTold + 1, lastFireMs: nowMs, correcting: true }, fire: true, cueKey, recovered: false };
  }

  if (input.bad) {
    const badSinceMs = state.badSinceMs ?? nowMs;
    const faults = input.faults?.length ? input.faults : [cueKey];
    const seen = Object.fromEntries(faults.map((key) => [key, state.seen[key] ?? nowMs])) as DriftState["seen"];
    const next: DriftState = { ...state, badSinceMs, goodSinceMs: null, blindSinceMs: null, seen };
    if (state.lastFireMs !== null && nowMs - state.lastFireMs < NEXT_CUE_GAP_MS) return quiet(next);
    // The worst mistake first. While that one waits to be repeated, another that is also there gets its turn.
    const due = faults.find((key) => {
      const ownMs = nowMs - (seen[key] ?? nowMs);
      const spellMs = nowMs - badSinceMs;
      // Sitting still, each mistake is timed on its own, but two that keep swapping must not silence each other.
      // In a movement one fault turns into the next within a rep, so the whole bad spell counts.
      const seenMs = PATIENT_MS[key] ? ownMs : input.exercise === "Desk Posture" ? Math.max(ownMs, spellMs - MIXED_SPELL_MS) : spellMs;
      const before = state.told[key];
      const cooled = !before || nowMs - before.atMs >= REPEAT_MS * 2 ** Math.min(2, Math.max(0, before.times - 1));
      return cooled && ownMs >= SETTLE_MS && seenMs >= sustainMsFor(input.exercise, key);
    });
    if (!due) return quiet(next);
    const told = { ...state.told, [due]: { atMs: nowMs, times: (state.told[due]?.times ?? 0) + 1 } };
    return { state: { ...next, blindTold: 0, lastFireMs: nowMs, told, correcting: true }, fire: true, cueKey: due, recovered: false };
  }

  const goodSinceMs = state.goodSinceMs ?? nowMs;
  const goodMs = nowMs - goodSinceMs;
  const next: DriftState = { ...state, goodSinceMs, blindSinceMs: null, badSinceMs: goodMs >= GOOD_BLIP_MS ? null : state.badSinceMs, seen: goodMs >= GOOD_BLIP_MS ? {} : state.seen };
  if (goodMs < RECOVERED_MS || !state.correcting) return quiet(next);
  const told = Object.fromEntries(Object.entries(state.told).map(([key, t]) => [key, { atMs: t.atMs, times: 0 }]));
  return { state: { ...next, blindTold: 0, told, correcting: false }, fire: false, recovered: true };
}
