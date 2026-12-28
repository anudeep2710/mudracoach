// The single pose state shared by the canvas drawing, the on-screen numbers and the coach.

import type { PoseMetrics } from "./angles";
import { holdSeconds, type RepCounterState } from "./repCounter";
import type { CueKey, ExerciseName, FormEvaluation, FormStatus } from "./rules";

export type PoseSource = "demo" | "live";

export interface PoseTelemetry {
  exercise: ExerciseName;
  /** "demo" = synthetic guided-demo figure (never the user's own movement). "live" = the user's camera. */
  source: PoseSource;
  /** True when the joints this exercise needs were actually seen in the frame. */
  tracked: boolean;
  status: FormStatus;
  cueKey: CueKey;
  /** Every mistake seen, the worst first. `cueKey` is the one shown. */
  faults: CueKey[];
  formHint: string;
  /** True when thresholds were tightened by the user's injury flags. */
  personalized: boolean;
  /** A reminder for a flagged joint the camera cannot judge. Shown, never spoken. */
  advisory: string | null;
  primaryMetricLabel: string;
  primaryMetricValue: number | null;
  secondaryMetricLabel: string;
  secondaryMetricValue: number | null;
  kneeAngle: number | null;
  /** Server convention: 90 = upright. */
  backAngle: number | null;
  elbowAngle: number | null;
  shoulderSymmetry: number | null;
  reps: number;
  /** Desk Posture: current good-posture streak, in seconds. */
  holdSeconds: number;
  /** Deepest primary angle of the last completed rep (the truthful number to send for a rep). */
  lastRepBottomAngle: number | null;
  lastRepMinBackAngle: number | null;
}

/** Before any frame has been processed: zero reps, nothing measured, nothing invented. */
export function initialTelemetry(exercise: ExerciseName, source: PoseSource = "demo"): PoseTelemetry {
  return {
    exercise,
    source,
    tracked: false,
    status: "good",
    cueKey: "body_not_visible",
    faults: [],
    formHint: "",
    personalized: false,
    advisory: null,
    primaryMetricLabel: "",
    primaryMetricValue: null,
    secondaryMetricLabel: "",
    secondaryMetricValue: null,
    kneeAngle: null,
    backAngle: null,
    elbowAngle: null,
    shoulderSymmetry: null,
    reps: 0,
    holdSeconds: 0,
    lastRepBottomAngle: null,
    lastRepMinBackAngle: null,
  };
}

export function buildTelemetry(
  exercise: ExerciseName,
  source: PoseSource,
  metrics: PoseMetrics,
  evaluation: FormEvaluation,
  counter: RepCounterState
): PoseTelemetry {
  /** An angle that could not be measured is left out, so it is never shown, sent or saved. */
  const seen = (angle: number | null) => (evaluation.measurable ? angle : null);
  return {
    exercise,
    source,
    tracked: evaluation.measurable,
    status: evaluation.status,
    cueKey: evaluation.cueKey,
    faults: evaluation.faults,
    formHint: evaluation.formHint,
    personalized: evaluation.personalized,
    advisory: evaluation.advisory,
    primaryMetricLabel: evaluation.primaryMetricLabel,
    primaryMetricValue: evaluation.primaryMetricValue,
    secondaryMetricLabel: evaluation.secondaryMetricLabel,
    secondaryMetricValue: evaluation.secondaryMetricValue,
    kneeAngle: seen(metrics.kneeAngle),
    backAngle: seen(metrics.backAngle),
    elbowAngle: seen(metrics.elbowAngle),
    shoulderSymmetry: metrics.shoulderSymmetry,
    reps: counter.reps,
    holdSeconds: holdSeconds(counter),
    lastRepBottomAngle: counter.lastRep?.bottomAngle ?? null,
    lastRepMinBackAngle: counter.lastRep?.minBackAngle ?? null,
  };
}
