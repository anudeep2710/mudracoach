// Pure geometry for the on-device pose engine. No React, no DOM, no MediaPipe import:
// everything here takes plain numbers so it can be table-tested and shared by the
// live camera loop and the guided demo.

export interface Point {
  x: number;
  y: number;
}

/** One MediaPipe-style landmark: x/y normalized to [0,1] of the frame, y pointing down. */
export interface PoseLandmark extends Point {
  z?: number;
  visibility?: number;
}

export type BodySide = "left" | "right";

/** MediaPipe Pose landmark indices used by MudraCoach. */
export const LM = {
  nose: 0,
  leftEar: 7,
  rightEar: 8,
  leftShoulder: 11,
  rightShoulder: 12,
  leftElbow: 13,
  rightElbow: 14,
  leftWrist: 15,
  rightWrist: 16,
  leftHip: 23,
  rightHip: 24,
  leftKnee: 25,
  rightKnee: 26,
  leftAnkle: 27,
  rightAnkle: 28,
} as const;

export const LANDMARK_COUNT = 33;

/** A joint below this visibility is treated as "not seen" and its angles become null. */
export const MIN_VISIBILITY = 0.3;

function finite(p: Point | null | undefined): p is Point {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/**
 * Interior angle at `b` (degrees, 0-180) formed by a-b-c.
 * Returns null when a point is missing or two points coincide: never a made-up 90.
 */
export function angleDeg(a: Point | null, b: Point | null, c: Point | null): number | null {
  if (!finite(a) || !finite(b) || !finite(c)) return null;
  const abx = a.x - b.x;
  const aby = a.y - b.y;
  const cbx = c.x - b.x;
  const cby = c.y - b.y;
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby);
  if (mag < 1e-9) return null;
  const cos = Math.min(1, Math.max(-1, (abx * cbx + aby * cby) / mag));
  return round1((Math.acos(cos) * 180) / Math.PI);
}

/**
 * Angle (degrees, 0-180) between the segment `from -> to` and straight up.
 * 0 = pointing straight up, 90 = horizontal, 180 = pointing straight down.
 */
export function segmentToVerticalDeg(from: Point | null, to: Point | null): number | null {
  if (!finite(from) || !finite(to)) return null;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-9) return null;
  // Up is -y in image coordinates.
  const cos = Math.min(1, Math.max(-1, -dy / len));
  return round1((Math.acos(cos) * 180) / Math.PI);
}

/** Torso lean: angle between hip -> shoulder and vertical. 0 = perfectly upright. */
export function torsoToVerticalDeg(shoulder: Point | null, hip: Point | null): number | null {
  return segmentToVerticalDeg(hip, shoulder);
}

/**
 * The "back angle" convention used by the Sarvam routes: higher = more upright
 * (90 = upright, 0 = horizontal or beyond). Convert here, once, and nowhere else.
 */
export function uprightnessFromLean(torsoLeanDeg: number | null): number | null {
  if (torsoLeanDeg === null) return null;
  return round1(Math.min(90, Math.max(0, 90 - torsoLeanDeg)));
}

/** Angle (degrees, 0-90) of a segment against the horizontal. 90 = vertical, 0 = flat. */
export function segmentToHorizontalDeg(a: Point | null, b: Point | null): number | null {
  if (!finite(a) || !finite(b)) return null;
  const dx = Math.abs(b.x - a.x);
  const dy = Math.abs(b.y - a.y);
  if (dx < 1e-9 && dy < 1e-9) return null;
  return round1((Math.atan2(dy, dx) * 180) / Math.PI);
}

/**
 * Shoulder levelness as a percentage (100 = level). The height difference between the
 * shoulders is measured against torso length, so it does not depend on distance to camera.
 * A tilt of 15% of the torso length scores 85.
 */
export function shoulderSymmetryPct(
  leftShoulder: Point | null,
  rightShoulder: Point | null,
  torsoLength: number | null
): number | null {
  if (!finite(leftShoulder) || !finite(rightShoulder)) return null;
  if (torsoLength === null || !Number.isFinite(torsoLength) || torsoLength < 1e-6) return null;
  const tilt = Math.abs(leftShoulder.y - rightShoulder.y) / torsoLength;
  return Math.round(Math.min(100, Math.max(0, 100 - tilt * 100)));
}

/**
 * Signed distance of `point` from the line a -> b, as a fraction of the line length.
 * Positive = the point is lower in the image (larger y) than the line at that spot.
 */
export function sagRatio(a: Point | null, b: Point | null, point: Point | null): number | null {
  if (!finite(a) || !finite(b) || !finite(point)) return null;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return null;
  const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lenSq;
  const projY = a.y + t * dy;
  return Math.round(((point.y - projY) / Math.sqrt(lenSq)) * 1000) / 1000;
}

// ---------------------------------------------------------------------------
// Landmarks -> metrics
// ---------------------------------------------------------------------------

export interface PoseMetrics {
  /** Body side the single-side metrics were measured on (the side the camera sees best). */
  side: BodySide;
  /** Hip-knee-ankle on `side`. 180 = straight leg. */
  kneeAngle: number | null;
  leftKneeAngle: number | null;
  rightKneeAngle: number | null;
  /** Shoulder-elbow-wrist on `side`. 180 = straight arm. */
  elbowAngle: number | null;
  /** Shoulder-hip-ankle on `side`. 180 = straight body line (plank / pushup). */
  bodyLineAngle: number | null;
  /** Positive when the hip hangs below the shoulder-ankle line (sagging), negative when piked. */
  hipSag: number | null;
  /** Hip -> shoulder against vertical. 0 = upright, 90 = horizontal, >90 = folded forward. */
  torsoLean: number | null;
  /** Server convention: 90 = upright, lower = more bent over. */
  backAngle: number | null;
  /** Ankle -> shoulder against horizontal. ~90 standing, ~0-30 in plank / down dog. */
  bodyInclination: number | null;
  /** Shoulder -> ear against vertical. Larger = head further forward. */
  neckLean: number | null;
  /** 100 = level shoulders. Only meaningful when facing the camera. */
  shoulderSymmetry: number | null;
  /** True when the shoulder is lower than the hip (a real forward fold / inversion). */
  shoulderBelowHip: boolean | null;
  /** Height of the hips in the frame: 0 = top edge, 1 = bottom edge. Null when no hip is clearly seen. */
  hipY: number | null;
  /** Distance shoulder -> hip on `side`, as a fraction of the frame height. */
  torsoLength: number | null;
  /**
   * How far the ankle is below the hip on `side`, as a fraction of the frame height. Null unless hip, knee and
   * ankle are all inside the picture: the pose model also guesses joints that are outside it.
   */
  legDrop: number | null;
  /** Shoulder width seen by the camera against torso length: near 0 side-on, about 0.7 facing the camera. */
  facing: number | null;
  /** True facing the camera, false side-on. Told from the shoulders and ears alone, so it also works at a desk. */
  frontOn: boolean | null;
  /** True when the ear is behind the shoulder: `neckLean` is then a head thrown back, not one pushed forward. */
  headBack: boolean | null;
  /** How far the face points up (+) or down (-), in degrees. Looking straight ahead reads about -10. */
  headPitch: number | null;
  /** Facing the camera: how far the ears are from level. Null side-on. */
  headTilt: number | null;
  /** Facing the camera: nose off the middle of the ears, against their distance. 0 = straight, 0.5 = about 35 degrees. */
  headTurn: number | null;
  /** Facing the camera: how far the shoulders are from level, in degrees. Null side-on. */
  shoulderTilt: number | null;
  /** Middle of the hips -> middle of the shoulders against vertical, only with both hips in the picture. */
  sideLean: number | null;
  /** True when either hand is held up: wrist clearly above its elbow. */
  handRaised: boolean | null;
  /** Hand higher than the ear, on `side`. */
  handAboveHead: boolean | null;
  /** Wrist -> shoulder against vertical. In a pushup, 0 = hand right under the shoulder. */
  armLean: number | null;
  /** Hip-shoulder-ear on `side`. 180 = head in line with the back. */
  neckBend: number | null;
  /** False when the head or a shoulder is cut off by the edge of the picture. */
  headInFrame: boolean | null;
}

export const EMPTY_METRICS: PoseMetrics = {
  side: "left",
  kneeAngle: null,
  leftKneeAngle: null,
  rightKneeAngle: null,
  elbowAngle: null,
  bodyLineAngle: null,
  hipSag: null,
  torsoLean: null,
  backAngle: null,
  bodyInclination: null,
  neckLean: null,
  shoulderSymmetry: null,
  shoulderBelowHip: null,
  hipY: null,
  torsoLength: null,
  legDrop: null,
  facing: null,
  frontOn: null,
  headBack: null,
  headPitch: null,
  headTilt: null,
  headTurn: null,
  shoulderTilt: null,
  sideLean: null,
  handRaised: null,
  handAboveHead: null,
  armLean: null,
  neckBend: null,
  headInFrame: null,
};

/**
 * Shoulder width against the distance from shoulders to ears. Above this the user faces the camera: webcam
 * footage read 1.3 to 2.3 facing it and up to 1.1 side-on or turning.
 */
const FRONT_SHOULDERS = 1.2;
/** A stretched neck lowers that number, so narrower shoulders still count when both ears are clearly apart. */
const FRONT_SHOULDERS_WITH_EARS = 0.8;
const FRONT_EARS = 0.4;
/** A nose sticks out from the line between the ears by about this share of the distance between them. */
const NOSE_DEPTH = 0.73;
/** A hand is up when the wrist is this far above the elbow, measured in shoulder-to-ear distances. */
const HAND_UP = 0.5;


/** The hips lead the squat count, so they must be seen clearly, not just possibly. */
const MIN_HIP_VISIBILITY = 0.5;

/** Whether a landmark lies inside the picture, with a sliver of tolerance at the edges. */
function inFrame(lm: PoseLandmark | undefined): boolean {
  return !!lm && lm.x >= -0.02 && lm.x <= 1.02 && lm.y >= -0.02 && lm.y <= 1.02;
}

function vis(lm: PoseLandmark | undefined): number {
  if (!lm) return 0;
  return typeof lm.visibility === "number" ? lm.visibility : 1;
}

function middle(a: Point | null, b: Point | null): Point | null {
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null;
}

type HeadMetrics = Pick<
  PoseMetrics,
  "frontOn" | "headBack" | "headPitch" | "headTilt" | "headTurn" | "shoulderTilt" | "sideLean" | "handRaised" | "headInFrame"
>;

/** What can be told from the head, shoulders and hands alone. `pt` returns null for a joint that is not seen. */
function headMetrics(landmarks: readonly PoseLandmark[], pt: (index: number) => Point | null, left: boolean): HeadMetrics {
  const ls = pt(LM.leftShoulder);
  const rs = pt(LM.rightShoulder);
  const le = pt(LM.leftEar);
  const re = pt(LM.rightEar);
  const nose = pt(LM.nose);
  const shoulder = left ? ls : rs;
  const ear = left ? le : re;
  const shoulders = middle(ls, rs);
  const ears = middle(le, re);
  const neck = shoulders && ears ? Math.hypot(ears.x - shoulders.x, ears.y - shoulders.y) : null;
  const wide = ls && rs && neck && neck > 1e-6 ? Math.abs(ls.x - rs.x) / neck : null;
  const earsApart = le && re && neck && neck > 1e-6 ? Math.hypot(le.x - re.x, le.y - re.y) / neck : 0;
  const frontOn = wide === null ? null : wide > FRONT_SHOULDERS || (wide > FRONT_SHOULDERS_WITH_EARS && earsApart > FRONT_EARS);
  const front = frontOn === true;
  const degrees = (rad: number) => round1((rad * 180) / Math.PI);
  /** 0 = level, whichever way round the two points are. */
  const offLevel = (a: Point, b: Point) => degrees(Math.atan2(Math.abs(a.y - b.y), Math.abs(a.x - b.x)));

  let headPitch: number | null = null;
  let headTilt: number | null = null;
  let headTurn: number | null = null;
  if (front && le && re && ears && nose) {
    const width = Math.hypot(le.x - re.x, le.y - re.y);
    if (width > 1e-6) {
      headTurn = Math.round((Math.abs(nose.x - ears.x) / width) * 100) / 100;
      headTilt = offLevel(le, re);
      headPitch = degrees(Math.asin(Math.min(1, Math.max(-1, (ears.y - nose.y) / (width * NOSE_DEPTH)))));
    }
  } else if (!front && ear && nose && Math.abs(nose.x - ear.x) > 1e-6) {
    headPitch = degrees(Math.atan2(ear.y - nose.y, Math.abs(nose.x - ear.x)));
  }

  const scale = neck ?? (shoulder && ear ? Math.hypot(ear.x - shoulder.x, ear.y - shoulder.y) : null);
  const hands = ([[LM.leftWrist, LM.leftElbow], [LM.rightWrist, LM.rightElbow]] as const)
    .filter(([, elbow]) => inFrame(landmarks[elbow]))
    .map(([wrist, elbow]) => {
      // A hand held up high leaves the picture at the top. The model then guesses it, but only upwards of a seen elbow.
      const aboveTop = landmarks[wrist].y < 0;
      return { wrist: aboveTop ? { x: landmarks[wrist].x, y: landmarks[wrist].y } : inFrame(landmarks[wrist]) ? pt(wrist) : null, elbow: pt(elbow) };
    })
    .filter((h): h is { wrist: Point; elbow: Point } => h.wrist !== null && h.elbow !== null);

  const hipsSeen = [LM.leftHip, LM.rightHip].every((i) => inFrame(landmarks[i]) && vis(landmarks[i]) >= MIN_HIP_VISIBILITY);
  const need = front ? [LM.nose, LM.leftShoulder, LM.rightShoulder] : [LM.nose, left ? LM.leftShoulder : LM.rightShoulder];
  return {
    frontOn,
    headBack: !front && ear && nose && shoulder ? (ear.x - shoulder.x) * (nose.x - ear.x) < 0 : null,
    headPitch,
    headTilt,
    headTurn,
    shoulderTilt: front && ls && rs ? offLevel(ls, rs) : null,
    sideLean: front && hipsSeen ? segmentToVerticalDeg(middle(pt(LM.leftHip), pt(LM.rightHip)), shoulders) : null,
    handRaised: scale === null || hands.length === 0 ? null : hands.some((h) => h.elbow.y - h.wrist.y > scale * HAND_UP),
    headInFrame: need.every((i) => inFrame(landmarks[i])),
  };
}

/** Picks the body side with the better-seen shoulder, hip, knee and ankle. */
export function pickSide(landmarks: readonly PoseLandmark[]): BodySide {
  const left = vis(landmarks[LM.leftShoulder]) + vis(landmarks[LM.leftHip]) + vis(landmarks[LM.leftKnee]) + vis(landmarks[LM.leftAnkle]);
  const right =
    vis(landmarks[LM.rightShoulder]) + vis(landmarks[LM.rightHip]) + vis(landmarks[LM.rightKnee]) + vis(landmarks[LM.rightAnkle]);
  return right > left ? "right" : "left";
}

/**
 * Turns normalized landmarks into joint metrics.
 * `aspect` is frame width / height: normalized x and y have different scales on a 16:9 frame,
 * so x is rescaled before any angle is measured (v1 skipped this and skewed every angle).
 */
export function computePoseMetrics(landmarks: readonly PoseLandmark[] | null | undefined, aspect = 1): PoseMetrics {
  if (!landmarks || landmarks.length < 29) return { ...EMPTY_METRICS };
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;

  const pt = (index: number): Point | null => {
    const lm = landmarks[index];
    if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y) || vis(lm) < MIN_VISIBILITY) return null;
    return { x: lm.x * a, y: lm.y };
  };

  const side = pickSide(landmarks);
  const L = side === "left";
  const shoulder = pt(L ? LM.leftShoulder : LM.rightShoulder);
  const elbow = pt(L ? LM.leftElbow : LM.rightElbow);
  const wrist = pt(L ? LM.leftWrist : LM.rightWrist);
  const hip = pt(L ? LM.leftHip : LM.rightHip);
  const knee = pt(L ? LM.leftKnee : LM.rightKnee);
  const ankle = pt(L ? LM.leftAnkle : LM.rightAnkle);
  const ownEar = pt(L ? LM.leftEar : LM.rightEar);
  const ear = ownEar ?? pt(LM.nose);

  const leftKneeAngle = angleDeg(pt(LM.leftHip), pt(LM.leftKnee), pt(LM.leftAnkle));
  const rightKneeAngle = angleDeg(pt(LM.rightHip), pt(LM.rightKnee), pt(LM.rightAnkle));

  const torsoLean = torsoToVerticalDeg(shoulder, hip);
  const torsoLength = shoulder && hip ? Math.hypot(shoulder.x - hip.x, shoulder.y - hip.y) : null;

  const hips = [landmarks[LM.leftHip], landmarks[LM.rightHip]].filter((lm) => Number.isFinite(lm.y) && vis(lm) >= MIN_HIP_VISIBILITY);
  const legInFrame = (L ? [LM.leftHip, LM.leftKnee, LM.leftAnkle] : [LM.rightHip, LM.rightKnee, LM.rightAnkle]).every((i) => inFrame(landmarks[i]));
  const leftShoulder = pt(LM.leftShoulder);
  const rightShoulder = pt(LM.rightShoulder);

  return {
    side,
    kneeAngle: angleDeg(hip, knee, ankle),
    leftKneeAngle,
    rightKneeAngle,
    elbowAngle: angleDeg(shoulder, elbow, wrist),
    bodyLineAngle: angleDeg(shoulder, hip, ankle),
    hipSag: sagRatio(ankle, shoulder, hip),
    torsoLean,
    backAngle: uprightnessFromLean(torsoLean),
    bodyInclination: segmentToHorizontalDeg(ankle, shoulder),
    neckLean: segmentToVerticalDeg(shoulder, ear),
    shoulderSymmetry: shoulderSymmetryPct(pt(LM.leftShoulder), pt(LM.rightShoulder), torsoLength),
    shoulderBelowHip: shoulder && hip ? shoulder.y > hip.y : null,
    hipY: hips.length > 0 ? hips.reduce((sum, lm) => sum + lm.y, 0) / hips.length : null,
    torsoLength,
    legDrop: hip && knee && ankle && legInFrame ? ankle.y - hip.y : null,
    facing: leftShoulder && rightShoulder && torsoLength ? Math.abs(leftShoulder.x - rightShoulder.x) / torsoLength : null,
    ...headMetrics(landmarks, pt, L),
    handAboveHead: wrist && ear ? wrist.y < ear.y : null,
    armLean: segmentToVerticalDeg(wrist, shoulder),
    neckBend: angleDeg(hip, shoulder, ownEar),
  };
}
