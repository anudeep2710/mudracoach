// When to speak an automatic correction, and when it has done its job. Pure: the caller passes the
// frame time in, so the same frames always give the same answer.

/** A form problem must persist this long before it counts as sustained (filters single-frame jitter). */
export const SUSTAINED_DRIFT_MS = 800;

export interface DriftState {
  /** When the current run of bad form began; null while form is good or cannot be measured. */
  badSinceMs: number | null;
  /** When a correction was last triggered; 0 before the first one. */
  lastFireMs: number;
  /** True from a triggered correction until form is good again. */
  correcting: boolean;
}

export interface DriftInput {
  /** False when the joints were not visible in this frame. */
  measurable: boolean;
  /** True when the joints were visible and form was not good. */
  bad: boolean;
  nowMs: number;
  /** Shortest gap between two corrections. */
  cooldownMs: number;
}

export interface DriftStep {
  state: DriftState;
  /** Speak a correction now. */
  fire: boolean;
  /** Form is good again after a correction: stop speaking it. */
  recovered: boolean;
}

export function createDriftState(): DriftState {
  return { badSinceMs: null, lastFireMs: 0, correcting: false };
}

export function stepDrift(state: DriftState, input: DriftInput): DriftStep {
  if (input.measurable && input.bad) {
    const badSinceMs = state.badSinceMs ?? input.nowMs;
    const sustained = input.nowMs - badSinceMs >= SUSTAINED_DRIFT_MS;
    const cooled = state.lastFireMs === 0 || input.nowMs - state.lastFireMs >= input.cooldownMs;
    if (sustained && cooled) {
      return { state: { badSinceMs, lastFireMs: input.nowMs, correcting: true }, fire: true, recovered: false };
    }
    return { state: badSinceMs === state.badSinceMs ? state : { ...state, badSinceMs }, fire: false, recovered: false };
  }
  // Good form, or joints out of view. Only good form that can be seen ends a correction.
  const recovered = state.correcting && input.measurable;
  if (state.badSinceMs === null && !recovered) return { state, fire: false, recovered: false };
  return { state: { ...state, badSinceMs: null, correcting: recovered ? false : state.correcting }, fire: false, recovered };
}
