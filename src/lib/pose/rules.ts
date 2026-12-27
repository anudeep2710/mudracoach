// Per-exercise biomechanical rules. Pure functions: metrics + the user's injury flags in,
// one evaluation out. The live camera loop and the guided demo both call `evaluatePose`,
// so what is drawn, what is shown as numbers and what is sent to Sarvam can never disagree.

import type { IndianLanguage } from "@/lib/languages";
import type { PoseMetrics } from "./angles";

export const EXERCISES = ["Squat", "Pushup", "Surya Namaskar", "Desk Posture"] as const;
export type ExerciseName = (typeof EXERCISES)[number];

export function isExerciseName(value: unknown): value is ExerciseName {
  return typeof value === "string" && (EXERCISES as readonly string[]).includes(value);
}

/** Unknown names fall back to Squat. */
export function toExerciseName(value: unknown): ExerciseName {
  return isExerciseName(value) ? value : "Squat";
}

export type FormStatus = "good" | "drift" | "alert";

export type CueKey =
  | "good_form"
  | "body_not_visible"
  | "get_in_position"
  | "turn_side_on"
  | "squat_too_deep"
  | "squat_knee_protect"
  | "squat_back_rounding"
  | "pushup_hips_sagging"
  | "pushup_hips_piking"
  | "pushup_shoulder_depth"
  | "surya_plank_sagging"
  | "surya_fold_bend_knees"
  | "surya_knee_too_deep"
  | "desk_neck_forward"
  | "desk_slouching"
  | "desk_shoulders_uneven";

export type OverlayJoint = "knee" | "elbow" | "hip" | "shoulder" | "neck";

export interface FormEvaluation {
  status: FormStatus;
  cueKey: CueKey;
  primaryMetricLabel: string;
  secondaryMetricLabel: string;
  /** One short English sentence explaining the status. */
  formHint: string;
  primaryMetricValue: number | null;
  secondaryMetricValue: number | null;
  primaryJoint: OverlayJoint;
  secondaryJoint: OverlayJoint;
  /** False when the joints this exercise needs are not visible; `status` is then not a form judgement. */
  measurable: boolean;
  /** True when a threshold was tightened because of the user's injury flags. */
  personalized: boolean;
  /**
   * A standing reminder for a flagged joint that the camera cannot judge (wrists). Shown on screen only:
   * it never makes the form "wrong" and is never spoken as a correction.
   */
  advisory: string | null;
}

// ---------------------------------------------------------------------------
// Injury flags
// ---------------------------------------------------------------------------

export interface InjuryProfile {
  rightKnee: boolean;
  leftKnee: boolean;
  lowerBack: boolean;
  shoulders: boolean;
  wrists: boolean;
  neck: boolean;
}

/** Reads the profile's free-text flags ("Right Knee", "left_knee", "Lower Back", ...). */
export function parseInjuryFlags(flags: readonly string[] | null | undefined): InjuryProfile {
  const out: InjuryProfile = { rightKnee: false, leftKnee: false, lowerBack: false, shoulders: false, wrists: false, neck: false };
  if (!flags) return out;
  for (const raw of flags) {
    if (typeof raw !== "string") continue;
    const flag = raw.toLowerCase().replace(/[_-]+/g, " ");
    if (flag.includes("knee")) {
      const right = flag.includes("right");
      const left = flag.includes("left");
      // "Knee" with no side, or "both knees": protect both.
      if (right || !left) out.rightKnee = true;
      if (left || !right) out.leftKnee = true;
    }
    if (!flag.includes("upper back") && /(lower back|lumbar|spine|\bback\b)/.test(flag)) out.lowerBack = true;
    if (flag.includes("shoulder")) out.shoulders = true;
    if (flag.includes("wrist")) out.wrists = true;
    if (/\bneck\b/.test(flag)) out.neck = true;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Thresholds (degrees). Each pair is [drift, alert].
// ---------------------------------------------------------------------------

export interface DepthLimit {
  drift: number;
  alert: number;
}

/** Squat knee angle must stay ABOVE these (smaller angle = deeper squat). */
export const SQUAT_KNEE_DEFAULT: DepthLimit = { drift: 70, alert: 60 };
/** Flagged knee: stay shallower than roughly parallel. */
export const SQUAT_KNEE_PROTECTED: DepthLimit = { drift: 95, alert: 85 };
/** Squat back uprightness (90 = upright) must stay ABOVE these. */
export const SQUAT_BACK_DEFAULT: DepthLimit = { drift: 58, alert: 48 };
export const SQUAT_BACK_PROTECTED: DepthLimit = { drift: 68, alert: 58 };

/** Pushup / plank body line (180 = straight) must stay ABOVE these. */
export const PLANK_LINE_DEFAULT: DepthLimit = { drift: 160, alert: 150 };
export const PLANK_LINE_PROTECTED: DepthLimit = { drift: 168, alert: 158 };

/**
 * Flagged shoulders: the pushup elbow must stay ABOVE these. The drift line sits below PUSHUP_DOWN_ELBOW
 * (100 degrees, repCounter.ts), so a protected, shallower pushup still counts as a rep.
 */
export const PUSHUP_ELBOW_PROTECTED: DepthLimit = { drift: 88, alert: 75 };

/** Surya Namaskar knee bend (lunge / chair phases) must stay ABOVE these. */
export const SURYA_KNEE_DEFAULT: DepthLimit = { drift: 60, alert: 50 };
export const SURYA_KNEE_PROTECTED: DepthLimit = { drift: 90, alert: 75 };

/** Desk posture: lean angles must stay BELOW these. */
export const DESK_NECK: DepthLimit = { drift: 25, alert: 40 };
export const DESK_NECK_PROTECTED: DepthLimit = { drift: 18, alert: 30 };
export const DESK_TORSO_DEFAULT: DepthLimit = { drift: 20, alert: 35 };
export const DESK_TORSO_PROTECTED: DepthLimit = { drift: 12, alert: 25 };
export const DESK_SYMMETRY_MIN = 85;
export const DESK_SYMMETRY_MIN_PROTECTED = 92;

/**
 * Above this the user faces the camera. Their knees then point at the lens, so a deep squat can read as a
 * straight leg or as an impossible 20 degrees: depth cannot be judged, only counted.
 */
export const FACING_CAMERA_MIN = 0.45;

export function squatKneeLimit(protectedKnee: boolean): DepthLimit {
  return protectedKnee ? SQUAT_KNEE_PROTECTED : SQUAT_KNEE_DEFAULT;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SEVERITY: Record<FormStatus, number> = { good: 0, drift: 1, alert: 2 };

interface Finding {
  status: FormStatus;
  cueKey: CueKey;
  hint: string;
  personalized: boolean;
}

function below(value: number, limit: DepthLimit): FormStatus {
  return value < limit.alert ? "alert" : value < limit.drift ? "drift" : "good";
}

function above(value: number, limit: DepthLimit): FormStatus {
  return value > limit.alert ? "alert" : value > limit.drift ? "drift" : "good";
}

/** Most severe finding wins; on a tie the earlier one (listed first by the rule) wins. */
function worst(findings: Finding[]): Finding | null {
  let top: Finding | null = null;
  for (const f of findings) {
    if (f.status === "good") continue;
    if (!top || SEVERITY[f.status] > SEVERITY[top.status]) top = f;
  }
  return top;
}

function deg(n: number): string {
  return `${Math.round(n)}°`;
}

interface Frame {
  primaryMetricLabel: string;
  secondaryMetricLabel: string;
  primaryMetricValue: number | null;
  secondaryMetricValue: number | null;
  primaryJoint: OverlayJoint;
  secondaryJoint: OverlayJoint;
}

function notVisible(frame: Frame): FormEvaluation {
  return {
    ...frame,
    status: "drift",
    cueKey: "body_not_visible",
    formHint: "Step back so your whole body is in the frame.",
    measurable: false,
    personalized: false,
    advisory: null,
  };
}

function conclude(frame: Frame, findings: Finding[], goodHint: string, tightened: boolean): FormEvaluation {
  const top = worst(findings);
  if (!top) {
    return { ...frame, status: "good", cueKey: "good_form", formHint: goodHint, measurable: true, personalized: tightened, advisory: null };
  }
  return {
    ...frame,
    status: top.status,
    cueKey: top.cueKey,
    formHint: top.hint,
    measurable: true,
    personalized: tightened || top.personalized,
    advisory: null,
  };
}

// ---------------------------------------------------------------------------
// Squat
// ---------------------------------------------------------------------------

function evaluateSquat(m: PoseMetrics, injury: InjuryProfile): FormEvaluation {
  const frame: Frame = {
    primaryMetricLabel: "Knee",
    secondaryMetricLabel: "Back",
    primaryMetricValue: m.kneeAngle,
    secondaryMetricValue: m.backAngle,
    primaryJoint: "knee",
    secondaryJoint: "hip",
  };
  // A joint outside the picture is a guess, so nothing is judged or shown from it.
  const blind: Frame = { ...frame, primaryMetricValue: null, secondaryMetricValue: null };
  if (m.legDrop === null) {
    const base = notVisible(blind);
    return m.hipY === null ? base : { ...base, formHint: "Move back until your feet are in the picture." };
  }
  if (m.facing !== null && m.facing > FACING_CAMERA_MIN) {
    return { ...notVisible(blind), cueKey: "turn_side_on", formHint: "Turn side-on so your form can be checked." };
  }

  const anyKnee = injury.leftKnee || injury.rightKnee;
  const findings: Finding[] = [];

  const knees: { side: "left" | "right"; angle: number }[] = [];
  if (m.leftKneeAngle !== null) knees.push({ side: "left", angle: m.leftKneeAngle });
  if (m.rightKneeAngle !== null) knees.push({ side: "right", angle: m.rightKneeAngle });
  if (knees.length === 0 && m.kneeAngle !== null) knees.push({ side: m.side, angle: m.kneeAngle });

  // If the flagged knee itself cannot be seen, protect whichever knee can (the safe direction).
  const flaggedSeen = knees.some((k) => (k.side === "left" ? injury.leftKnee : injury.rightKnee));
  for (const k of knees) {
    const isFlagged = k.side === "left" ? injury.leftKnee : injury.rightKnee;
    const protect = isFlagged || (anyKnee && !flaggedSeen);
    const limit = squatKneeLimit(protect);
    const status = below(k.angle, limit);
    if (status === "good") continue;
    const flaggedName = injury.rightKnee && injury.leftKnee ? "Knees" : injury.rightKnee ? "Right knee" : "Left knee";
    findings.push({
      status,
      cueKey: protect ? "squat_knee_protect" : "squat_too_deep",
      hint: protect
        ? `${flaggedName} flagged: stay above ${deg(limit.drift)}. You are at ${deg(k.angle)}.`
        : `Too deep: knee at ${deg(k.angle)}. Stay above ${deg(limit.drift)}.`,
      personalized: protect,
    });
  }

  if (m.backAngle !== null) {
    const limit = injury.lowerBack ? SQUAT_BACK_PROTECTED : SQUAT_BACK_DEFAULT;
    const status = below(m.backAngle, limit);
    if (status !== "good") {
      findings.push({
        status,
        cueKey: "squat_back_rounding",
        hint: injury.lowerBack
          ? `Lower back flagged: keep your torso above ${deg(limit.drift)}. You are at ${deg(m.backAngle)}.`
          : `Leaning too far forward: back at ${deg(m.backAngle)}. Keep it above ${deg(limit.drift)}.`,
        personalized: injury.lowerBack,
      });
    }
  }

  const tightened = anyKnee || injury.lowerBack;
  return conclude(
    frame,
    findings,
    tightened ? "Safe range for your injury flags. Controlled and steady." : "Knees and back in a safe range.",
    tightened
  );
}

// ---------------------------------------------------------------------------
// Pushup
// ---------------------------------------------------------------------------

function plankFinding(m: PoseMetrics, injury: InjuryProfile, sagCue: CueKey, allowPike: boolean): Finding | null {
  if (m.bodyLineAngle === null) return null;
  const limit = injury.lowerBack ? PLANK_LINE_PROTECTED : PLANK_LINE_DEFAULT;
  const status = below(m.bodyLineAngle, limit);
  if (status === "good") return null;
  const sagging = (m.hipSag ?? 0) > 0;
  if (!sagging && allowPike) return null;
  return {
    status,
    cueKey: sagging ? sagCue : "pushup_hips_piking",
    hint: sagging
      ? injury.lowerBack
        ? `Lower back flagged: hips are sagging (${deg(m.bodyLineAngle)}). Hold above ${deg(limit.drift)} or drop to your knees.`
        : `Hips are sagging: body line ${deg(m.bodyLineAngle)}. Hold above ${deg(limit.drift)}.`
      : `Hips are too high: body line ${deg(m.bodyLineAngle)}. Aim for a straight line.`,
    personalized: injury.lowerBack,
  };
}

function evaluatePushup(m: PoseMetrics, injury: InjuryProfile): FormEvaluation {
  const frame: Frame = {
    primaryMetricLabel: "Elbow",
    secondaryMetricLabel: "Body line",
    primaryMetricValue: m.elbowAngle,
    secondaryMetricValue: m.bodyLineAngle,
    primaryJoint: "elbow",
    secondaryJoint: "hip",
  };
  if (m.bodyLineAngle === null || m.bodyInclination === null) return notVisible(frame);

  // Still standing or kneeling up: nothing to judge yet.
  if (m.bodyInclination > 45) {
    return {
      ...frame,
      status: "good",
      cueKey: "get_in_position",
      formHint: "Get into a plank, side-on to the camera, to start.",
      measurable: true,
      personalized: false,
      advisory: null,
    };
  }

  const findings: Finding[] = [];
  const line = plankFinding(m, injury, "pushup_hips_sagging", false);
  if (line) findings.push(line);

  if (injury.shoulders && m.elbowAngle !== null) {
    const status = below(m.elbowAngle, PUSHUP_ELBOW_PROTECTED);
    if (status !== "good") {
      findings.push({
        status,
        cueKey: "pushup_shoulder_depth",
        hint: `Shoulders flagged: do not go so low. Keep your elbows above ${deg(PUSHUP_ELBOW_PROTECTED.drift)}. You are at ${deg(m.elbowAngle)}.`,
        personalized: true,
      });
    }
  }

  return conclude(
    frame,
    findings,
    injury.lowerBack
      ? "Straight line held, safe for your lower back."
      : injury.shoulders
      ? "Straight line, at a safe depth for your shoulders."
      : "Straight line from shoulders to heels.",
    injury.lowerBack || injury.shoulders
  );
}

// ---------------------------------------------------------------------------
// Surya Namaskar
// ---------------------------------------------------------------------------

function evaluateSurya(m: PoseMetrics, injury: InjuryProfile): FormEvaluation {
  const frame: Frame = {
    primaryMetricLabel: "Torso fold",
    secondaryMetricLabel: "Knee",
    primaryMetricValue: m.torsoLean,
    secondaryMetricValue: m.kneeAngle,
    primaryJoint: "hip",
    secondaryJoint: "knee",
  };
  if (m.torsoLean === null || m.bodyInclination === null) return notVisible(frame);

  const anyKnee = injury.leftKnee || injury.rightKnee;
  const findings: Finding[] = [];
  const onFloor = m.bodyInclination < 35;

  // Plank / chaturanga phase: sagging hips load the lower back. A pike here is just down dog.
  if (onFloor) {
    const sag = plankFinding(m, injury, "surya_plank_sagging", true);
    if (sag) findings.push(sag);
  }

  // Standing forward fold with locked knees pulls on the lower back.
  if (injury.lowerBack && !onFloor && m.shoulderBelowHip === true && m.bodyInclination > 55 && m.kneeAngle !== null) {
    if (m.torsoLean > 75 && m.kneeAngle > 165) {
      findings.push({
        status: m.torsoLean > 120 ? "alert" : "drift",
        cueKey: "surya_fold_bend_knees",
        hint: "Lower back flagged: soften your knees in the forward fold.",
        personalized: true,
      });
    }
  }

  // Lunge / chair phases: limit how deep the knee bends.
  if (!onFloor && m.kneeAngle !== null) {
    const limit = anyKnee ? SURYA_KNEE_PROTECTED : SURYA_KNEE_DEFAULT;
    const status = below(m.kneeAngle, limit);
    if (status !== "good") {
      findings.push({
        status,
        cueKey: "surya_knee_too_deep",
        hint: anyKnee
          ? `Knee flagged: keep the bend above ${deg(limit.drift)}. You are at ${deg(m.kneeAngle)}.`
          : `Knee bend too deep (${deg(m.kneeAngle)}). Stay above ${deg(limit.drift)}.`,
        personalized: anyKnee,
      });
    }
  }

  const tightened = anyKnee || injury.lowerBack;
  return conclude(frame, findings, tightened ? "Flowing safely within your injury limits." : "Smooth, controlled flow.", tightened);
}

// ---------------------------------------------------------------------------
// Desk posture
// ---------------------------------------------------------------------------

function evaluateDesk(m: PoseMetrics, injury: InjuryProfile): FormEvaluation {
  const frame: Frame = {
    primaryMetricLabel: "Neck tilt",
    secondaryMetricLabel: "Torso lean",
    primaryMetricValue: m.neckLean,
    secondaryMetricValue: m.torsoLean,
    primaryJoint: "neck",
    secondaryJoint: "hip",
  };
  if (m.neckLean === null && m.torsoLean === null) return notVisible(frame);

  const findings: Finding[] = [];

  if (m.neckLean !== null) {
    const limit = injury.neck ? DESK_NECK_PROTECTED : DESK_NECK;
    const status = above(m.neckLean, limit);
    if (status !== "good") {
      findings.push({
        status,
        cueKey: "desk_neck_forward",
        hint: injury.neck
          ? `Neck flagged: head is ${deg(m.neckLean)} forward. Keep it within ${deg(limit.drift)}.`
          : `Head is ${deg(m.neckLean)} forward. Bring your ears back over your shoulders.`,
        personalized: injury.neck,
      });
    }
  }

  if (m.torsoLean !== null) {
    const limit = injury.lowerBack ? DESK_TORSO_PROTECTED : DESK_TORSO_DEFAULT;
    const status = above(m.torsoLean, limit);
    if (status !== "good") {
      findings.push({
        status,
        cueKey: "desk_slouching",
        hint: injury.lowerBack
          ? `Lower back flagged: torso is leaning ${deg(m.torsoLean)}. Sit tall, within ${deg(limit.drift)}.`
          : `Slouching: torso is leaning ${deg(m.torsoLean)}. Sit tall.`,
        personalized: injury.lowerBack,
      });
    }
  }

  const levelMin = injury.shoulders ? DESK_SYMMETRY_MIN_PROTECTED : DESK_SYMMETRY_MIN;
  if (m.shoulderSymmetry !== null && m.shoulderSymmetry < levelMin) {
    findings.push({
      status: "drift",
      cueKey: "desk_shoulders_uneven",
      hint: injury.shoulders
        ? `Shoulders flagged: they are ${m.shoulderSymmetry}% level. Relax and level them to ${levelMin}% or more.`
        : `Shoulders are uneven (${m.shoulderSymmetry}% level). Relax and level them.`,
      personalized: injury.shoulders,
    });
  }

  return conclude(
    frame,
    findings,
    injury.lowerBack ? "Tall, neutral posture: good for your lower back." : "Tall, neutral posture.",
    injury.lowerBack || injury.neck || injury.shoulders
  );
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** The camera cannot see how a wrist is loaded, so this is a reminder and not a judgement. */
export const WRIST_ADVISORY = "Wrists flagged: make fists or hold dumbbells so your wrists stay straight, or raise your hands on a bench.";

export function evaluatePose(
  exercise: ExerciseName,
  metrics: PoseMetrics,
  injuryFlags: readonly string[] | null | undefined
): FormEvaluation {
  const injury = parseInjuryFlags(injuryFlags);
  switch (exercise) {
    case "Squat":
      return evaluateSquat(metrics, injury);
    case "Pushup":
      return { ...evaluatePushup(metrics, injury), advisory: injury.wrists ? WRIST_ADVISORY : null };
    case "Surya Namaskar":
      return evaluateSurya(metrics, injury);
    case "Desk Posture":
      return evaluateDesk(metrics, injury);
  }
}

/** Short English wording for each cue (used as on-screen text and as input to translation / TTS). */
export const CUE_TEXT_EN: Record<CueKey, string> = {
  good_form: "Great form, keep going.",
  body_not_visible: "Step back so I can see your whole body.",
  get_in_position: "Get into position to start.",
  turn_side_on: "Turn side-on so I can check your form.",
  squat_too_deep: "Not so deep, ease up a little.",
  squat_knee_protect: "Shallower squat, protect your knee.",
  squat_back_rounding: "Chest up, keep your back straighter.",
  pushup_hips_sagging: "Lift your hips, keep a straight line.",
  pushup_hips_piking: "Lower your hips into a straight line.",
  pushup_shoulder_depth: "Not so low, protect your shoulders.",
  surya_plank_sagging: "Hold your core, do not let your hips drop.",
  surya_fold_bend_knees: "Bend your knees a little in the fold.",
  surya_knee_too_deep: "Do not bend the knee so deep.",
  desk_neck_forward: "Bring your head back over your shoulders.",
  desk_slouching: "Sit tall and straighten your back.",
  desk_shoulders_uneven: "Level your shoulders.",
};

/**
 * A ready-made cue in the user's own script, when one of the language's three stock phrases
 * really says the same thing. Returns null otherwise, so nothing mismatched is ever spoken.
 */
export function nativeCueFor(cueKey: CueKey, language: IndianLanguage): string | null {
  switch (cueKey) {
    case "good_form":
      return language.sampleGoodCue;
    case "squat_too_deep":
    case "squat_knee_protect":
    case "squat_back_rounding":
      return language.sampleSquatCue;
    case "desk_neck_forward":
    case "desk_slouching":
    case "desk_shoulders_uneven":
      return language.samplePostureCue;
    default:
      return null;
  }
}
