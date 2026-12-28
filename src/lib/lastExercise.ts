import { exerciseFromParam } from "./deepLink";
import type { ExerciseName } from "./pose/rules";

// The movement the user chose last, kept on this device so the next visit opens on it.
const KEY = "mudracoach:last-exercise";

export function rememberExercise(exercise: ExerciseName): void {
  try {
    window.localStorage.setItem(KEY, exercise);
  } catch {
    // Storage is off: the next visit opens on Squat.
  }
}

export function lastExercise(): ExerciseName | null {
  try {
    return exerciseFromParam(window.localStorage.getItem(KEY));
  } catch {
    return null;
  }
}
