// Guided demo: generates synthetic MediaPipe-shaped landmarks for a side-on athlete.
// The demo does NOT compute its own angles or reps. Its landmarks go through exactly the same
// computePoseMetrics -> evaluatePose -> updateRepCounter pipeline as the live camera,
// so the silhouette, the overlay numbers and the telemetry can never drift apart.

import { LANDMARK_COUNT, LM, type Point, type PoseLandmark } from "./angles";
import { parseInjuryFlags, PUSHUP_ELBOW_PROTECTED, squatKneeLimit, type ExerciseName } from "./rules";

export type DemoScenario = "good" | "drift";

interface SideJoints {
  ankle: Point;
  knee: Point;
  hip: Point;
  shoulder: Point;
  elbow: Point;
  wrist: Point;
  ear: Point;
}

const RAD = Math.PI / 180;
const FLOOR_Y = 0.9;

function polar(origin: Point, length: number, fromVerticalDeg: number): Point {
  // 0 deg = straight up, positive = leaning toward +x.
  return { x: origin.x + length * Math.sin(fromVerticalDeg * RAD), y: origin.y - length * Math.cos(fromVerticalDeg * RAD) };
}

function lerp(a: Point, b: Point, t: number): Point {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

function smooth(t: number): number {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
}

/** 0 at the top of the movement, 1 at the bottom, looping every `periodMs`. */
function cycle(timeMs: number, periodMs: number): number {
  return 0.5 - 0.5 * Math.cos((2 * Math.PI * (timeMs % periodMs)) / periodMs);
}

// --- Squat ------------------------------------------------------------------

function squatJoints(depth: number, scenario: DemoScenario, flags: readonly string[]): SideJoints {
  const injury = parseInjuryFlags(flags);
  const kneeLimit = squatKneeLimit(injury.leftKnee || injury.rightKnee);
  // "Good" demonstrates the depth that is safe for THIS user; "drift" goes clearly too deep.
  const bottomKnee = scenario === "good" ? Math.max(85, kneeLimit.drift + 8) : 62;
  const maxLean = scenario === "good" ? (injury.lowerBack ? 16 : 24) : 40;

  const kneeAngle = 172 - depth * (172 - bottomKnee);
  const lean = 4 + depth * (maxLean - 4);
  const shin = (180 - kneeAngle) * 0.35;
  const thigh = 180 - kneeAngle - shin;

  const ankle: Point = { x: 0.03, y: FLOOR_Y };
  const knee = polar(ankle, 0.21, shin);
  const hip = polar(knee, 0.22, -thigh);
  const shoulder = polar(hip, 0.26, lean);
  const elbow = polar(shoulder, 0.13, 100 + depth * 10);
  const wrist = polar(elbow, 0.12, 80);
  const ear = polar(shoulder, 0.085, lean + 8);
  return { ankle, knee, hip, shoulder, elbow, wrist, ear };
}

// --- Pushup -----------------------------------------------------------------

function pushupJoints(depth: number, scenario: DemoScenario, flags: readonly string[]): SideJoints {
  const upper = 0.14;
  const fore = 0.13;
  // Flagged shoulders: the "good" figure stays above the protected depth but still low enough to count as a rep.
  const bottomElbow = scenario === "good" && parseInjuryFlags(flags).shoulders ? PUSHUP_ELBOW_PROTECTED.drift + 5 : 85;
  const elbowAngle = 168 - depth * (168 - bottomElbow);
  const reach = Math.sqrt(upper * upper + fore * fore - 2 * upper * fore * Math.cos(elbowAngle * RAD));

  const wrist: Point = { x: 0.2, y: FLOOR_Y };
  const ankle: Point = { x: -0.38, y: 0.88 };
  const shoulder: Point = { x: wrist.x, y: FLOOR_Y - reach };

  const along = (upper * upper - fore * fore + reach * reach) / (2 * reach);
  const out = Math.sqrt(Math.max(0, upper * upper - along * along));
  const elbow: Point = { x: shoulder.x - out, y: shoulder.y + along };

  const sag = scenario === "drift" ? 0.075 : 0; // body line of about 154 degrees: clearly sagging
  const mid = lerp(ankle, shoulder, 0.5);
  const hip: Point = { x: mid.x, y: mid.y + sag };
  const knee = lerp(ankle, hip, 0.5);

  const len = Math.hypot(shoulder.x - ankle.x, shoulder.y - ankle.y) || 1;
  const ear: Point = {
    x: shoulder.x + (0.085 * (shoulder.x - ankle.x)) / len,
    y: shoulder.y + (0.085 * (shoulder.y - ankle.y)) / len - 0.015,
  };
  return { ankle, knee, hip, shoulder, elbow, wrist, ear };
}

// --- Surya Namaskar ---------------------------------------------------------

function j(
  ankle: [number, number],
  knee: [number, number],
  hip: [number, number],
  shoulder: [number, number],
  elbow: [number, number],
  wrist: [number, number],
  ear: [number, number]
): SideJoints {
  const p = (v: [number, number]): Point => ({ x: v[0], y: v[1] });
  return { ankle: p(ankle), knee: p(knee), hip: p(hip), shoulder: p(shoulder), elbow: p(elbow), wrist: p(wrist), ear: p(ear) };
}

const SURYA_STAND = j([0, 0.9], [0, 0.7], [0, 0.5], [0, 0.26], [0, 0.14], [0, 0.04], [0.005, 0.185]);
const SURYA_FOLD = j([0, 0.9], [0.03, 0.7], [-0.04, 0.5], [0.1, 0.68], [0.1, 0.79], [0.1, 0.88], [0.12, 0.755]);
const SURYA_PLANK = j([-0.3, 0.88], [-0.14, 0.8], [0.02, 0.725], [0.24, 0.62], [0.24, 0.75], [0.24, 0.88], [0.315, 0.59]);
const SURYA_PLANK_SAG = j([-0.3, 0.88], [-0.14, 0.84], [0.02, 0.8], [0.24, 0.62], [0.24, 0.75], [0.24, 0.88], [0.315, 0.585]);
const SURYA_DOG = j([-0.25, 0.9], [-0.17, 0.72], [-0.05, 0.5], [0.13, 0.7], [0.19, 0.79], [0.25, 0.88], [0.165, 0.765]);

const SURYA_SEGMENT_MS = 1300;

function blend(a: SideJoints, b: SideJoints, t: number): SideJoints {
  return {
    ankle: lerp(a.ankle, b.ankle, t),
    knee: lerp(a.knee, b.knee, t),
    hip: lerp(a.hip, b.hip, t),
    shoulder: lerp(a.shoulder, b.shoulder, t),
    elbow: lerp(a.elbow, b.elbow, t),
    wrist: lerp(a.wrist, b.wrist, t),
    ear: lerp(a.ear, b.ear, t),
  };
}

function suryaJoints(timeMs: number, scenario: DemoScenario): SideJoints {
  const plank = scenario === "drift" ? SURYA_PLANK_SAG : SURYA_PLANK;
  // The final stand -> stand segment is a breath at the top before the next round.
  const frames = [SURYA_STAND, SURYA_FOLD, plank, SURYA_DOG, SURYA_FOLD, SURYA_STAND, SURYA_STAND];
  const segments = frames.length - 1;
  const pos = (timeMs % (segments * SURYA_SEGMENT_MS)) / SURYA_SEGMENT_MS;
  const index = Math.min(segments - 1, Math.floor(pos));
  return blend(frames[index], frames[index + 1], smooth(pos - index));
}

// --- Desk posture -----------------------------------------------------------

function deskJoints(timeMs: number, scenario: DemoScenario): SideJoints {
  const breath = 0.003 * Math.sin((2 * Math.PI * timeMs) / 4000);
  const hip: Point = { x: -0.08, y: 0.66 };
  const knee: Point = { x: 0.12, y: 0.66 };
  const ankle: Point = { x: 0.12, y: FLOOR_Y };
  const shoulder: Point = scenario === "good" ? { x: -0.07, y: 0.4 + breath } : { x: 0.03, y: 0.43 + breath };
  const ear: Point = scenario === "good" ? { x: -0.05, y: 0.31 + breath } : { x: 0.085, y: 0.36 + breath };
  const elbow: Point = { x: shoulder.x + 0.03, y: shoulder.y + 0.14 };
  const wrist: Point = { x: elbow.x + 0.13, y: elbow.y };
  return { ankle, knee, hip, shoulder, elbow, wrist, ear };
}

// --- Public -----------------------------------------------------------------

/**
 * Synthetic landmarks (normalized to the frame, like MediaPipe output) for the guided demo.
 * `aspect` is frame width / height.
 */
export function demoLandmarks(
  exercise: ExerciseName,
  scenario: DemoScenario,
  timeMs: number,
  injuryFlags: readonly string[],
  aspect: number
): PoseLandmark[] {
  const joints: SideJoints =
    exercise === "Squat"
      ? squatJoints(cycle(timeMs, 4000), scenario, injuryFlags)
      : exercise === "Pushup"
      ? pushupJoints(cycle(timeMs, 3200), scenario, injuryFlags)
      : exercise === "Surya Namaskar"
      ? suryaJoints(timeMs, scenario)
      : deskJoints(timeMs, scenario);

  const a = aspect > 0 ? aspect : 1;
  const centerX = a / 2;
  const landmarks: PoseLandmark[] = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));

  // Joints are authored in "height units" around x = 0; convert to normalized frame coordinates.
  const put = (index: number, p: Point, visibility: number, dx = 0, dy = 0) => {
    landmarks[index] = { x: (centerX + p.x + dx) / a, y: p.y + dy, z: 0, visibility };
  };

  // Near (left) side is fully visible. The far side sits a touch behind it, as in a real side view.
  const far = 0.014;
  put(LM.leftAnkle, joints.ankle, 1);
  put(LM.leftKnee, joints.knee, 1);
  put(LM.leftHip, joints.hip, 1);
  put(LM.leftShoulder, joints.shoulder, 1);
  put(LM.leftElbow, joints.elbow, 1);
  put(LM.leftWrist, joints.wrist, 1);
  put(LM.leftEar, joints.ear, 1);
  put(LM.rightAnkle, joints.ankle, 0.6, far);
  put(LM.rightKnee, joints.knee, 0.6, far);
  put(LM.rightHip, joints.hip, 0.6, far);
  put(LM.rightShoulder, joints.shoulder, 0.6, far);
  put(LM.rightElbow, joints.elbow, 0.6, far);
  put(LM.rightWrist, joints.wrist, 0.6, far);
  put(LM.rightEar, joints.ear, 0.6, far);
  put(LM.nose, joints.ear, 1, 0.035, 0.012);

  return landmarks;
}
