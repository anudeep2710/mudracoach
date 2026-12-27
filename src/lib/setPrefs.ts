// Spotter's set target, rest time and auto-save choice, plus the one-time framing tip. Kept on this device.

export const REP_TARGETS = [10, 12, 15] as const;
export const HOLD_TARGET_SECONDS = 45;
export const REST_OPTIONS = [30, 45, 60] as const;

export interface SetPrefs {
  /** Reps that complete a set. 0 = no target. Any target also turns on the 45-second hold for desk posture. */
  targetReps: number;
  /** Seconds of rest after a saved set. 0 = no timer. */
  restSeconds: number;
  autoSave: boolean;
}

export const NO_SET_PREFS: SetPrefs = { targetReps: 0, restSeconds: 0, autoSave: false };

const PREFS_KEY = "mudracoach:set-prefs";
const TIP_KEY = "mudracoach:framing-tip";

export function readSetPrefs(): SetPrefs {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}") as Partial<SetPrefs>;
    const targetReps = REP_TARGETS.find((n) => n === raw.targetReps) ?? 0;
    return {
      targetReps,
      restSeconds: REST_OPTIONS.find((n) => n === raw.restSeconds) ?? 0,
      autoSave: targetReps > 0 && raw.autoSave === true,
    };
  } catch {
    return NO_SET_PREFS;
  }
}

export function writeSetPrefs(prefs: SetPrefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage is off: the choice lasts until the page is closed.
  }
}

export function framingTipDismissed(): boolean {
  try {
    return window.localStorage.getItem(TIP_KEY) === "done";
  } catch {
    return false;
  }
}

export function dismissFramingTip(): void {
  try {
    window.localStorage.setItem(TIP_KEY, "done");
  } catch {
    // Storage is off: the tip will show again next time.
  }
}
