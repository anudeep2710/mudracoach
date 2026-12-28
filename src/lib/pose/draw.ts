// Canvas drawing for the pose stage. Everything is drawn from the same landmarks, metrics and
// evaluation that produced the telemetry, for both the live camera and the guided demo.

import { LM, MIN_VISIBILITY, type BodySide, type PoseLandmark, type PoseMetrics } from "./angles";
import type { FormEvaluation, FormStatus, OverlayJoint } from "./rules";

// Status is the one thing on the stage that carries colour. Toned to sit on the mat-dark backdrop.
export const STATUS_COLORS: Record<FormStatus, { stroke: string; text: string }> = {
  good: { stroke: "#4cc38a", text: "#4cc38a" },
  drift: { stroke: "#e2a336", text: "#e2a336" },
  alert: { stroke: "#e5484d", text: "#f0787c" },
};

const STAGE = {
  backdrop: "#161513",
  grid: "rgba(239, 233, 222, 0.04)",
  floor: "rgba(239, 233, 222, 0.22)",
  farLimb: "rgba(170, 163, 152, 0.45)",
  joint: "#efe9de",
  calloutFill: "rgba(22, 21, 19, 0.9)",
  calloutLine: "rgba(239, 233, 222, 0.16)",
} as const;

export interface DrawOptions {
  width: number;
  height: number;
  /** Mirror horizontally (selfie view). Only the front camera is mirrored. */
  mirrored: boolean;
}

interface Px {
  x: number;
  y: number;
}

function px(landmarks: readonly PoseLandmark[], index: number, o: DrawOptions): Px | null {
  const lm = landmarks[index];
  if (!lm || !Number.isFinite(lm.x) || !Number.isFinite(lm.y)) return null;
  if (typeof lm.visibility === "number" && lm.visibility < MIN_VISIBILITY) return null;
  return { x: (o.mirrored ? 1 - lm.x : lm.x) * o.width, y: lm.y * o.height };
}

function line(ctx: CanvasRenderingContext2D, a: Px | null, b: Px | null): void {
  if (!a || !b) return;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
}

function sideIndices(side: BodySide) {
  return side === "left"
    ? { shoulder: LM.leftShoulder, elbow: LM.leftElbow, wrist: LM.leftWrist, hip: LM.leftHip, knee: LM.leftKnee, ankle: LM.leftAnkle, ear: LM.leftEar }
    : { shoulder: LM.rightShoulder, elbow: LM.rightElbow, wrist: LM.rightWrist, hip: LM.rightHip, knee: LM.rightKnee, ankle: LM.rightAnkle, ear: LM.rightEar };
}

/** Mat-dark backdrop with a faint neutral grid and a floor line (guided demo only). */
export function drawBackdrop(ctx: CanvasRenderingContext2D, o: DrawOptions): void {
  ctx.fillStyle = STAGE.backdrop;
  ctx.fillRect(0, 0, o.width, o.height);
  ctx.strokeStyle = STAGE.grid;
  ctx.lineWidth = 1;
  const step = Math.max(24, Math.round(o.height / 10));
  for (let x = 0; x < o.width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, o.height);
    ctx.stroke();
  }
  for (let y = 0; y < o.height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(o.width, y);
    ctx.stroke();
  }
  ctx.strokeStyle = STAGE.floor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(o.width * 0.08, o.height * 0.915);
  ctx.lineTo(o.width * 0.92, o.height * 0.915);
  ctx.stroke();
}

/** Thin skeleton over the camera image. */
export function drawSkeleton(
  ctx: CanvasRenderingContext2D,
  landmarks: readonly PoseLandmark[],
  /** Null while the form cannot be judged: the lines are then neutral, so they do not read as a warning. */
  status: FormStatus | null,
  o: DrawOptions
): void {
  const pairs: [number, number][] = [
    [LM.leftShoulder, LM.rightShoulder],
    [LM.leftShoulder, LM.leftHip],
    [LM.rightShoulder, LM.rightHip],
    [LM.leftHip, LM.rightHip],
    [LM.leftHip, LM.leftKnee],
    [LM.leftKnee, LM.leftAnkle],
    [LM.rightHip, LM.rightKnee],
    [LM.rightKnee, LM.rightAnkle],
    [LM.leftShoulder, LM.leftElbow],
    [LM.leftElbow, LM.leftWrist],
    [LM.rightShoulder, LM.rightElbow],
    [LM.rightElbow, LM.rightWrist],
  ];
  const unit = Math.max(2, o.height / 110);
  ctx.save();
  ctx.strokeStyle = status ? STATUS_COLORS[status].stroke : STAGE.joint;
  ctx.lineWidth = unit * 1.3;
  ctx.lineCap = "round";
  for (const [a, b] of pairs) line(ctx, px(landmarks, a, o), px(landmarks, b, o));
  ctx.fillStyle = STAGE.joint;
  for (const index of new Set(pairs.flat())) {
    const p = px(landmarks, index, o);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, unit, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Solid athletic silhouette for the guided demo: far limbs dimmed, near limbs bright. */
export function drawSilhouette(
  ctx: CanvasRenderingContext2D,
  landmarks: readonly PoseLandmark[],
  side: BodySide,
  status: FormStatus,
  o: DrawOptions
): void {
  const near = sideIndices(side);
  const far = sideIndices(side === "left" ? "right" : "left");
  const colors = STATUS_COLORS[status];
  const unit = o.height / 360;

  const limbs = (s: ReturnType<typeof sideIndices>, width: number) => {
    ctx.lineWidth = width;
    line(ctx, px(landmarks, s.ankle, o), px(landmarks, s.knee, o));
    line(ctx, px(landmarks, s.knee, o), px(landmarks, s.hip, o));
    line(ctx, px(landmarks, s.shoulder, o), px(landmarks, s.elbow, o));
    line(ctx, px(landmarks, s.elbow, o), px(landmarks, s.wrist, o));
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // Far-side limbs, dimmed.
  ctx.strokeStyle = STAGE.farLimb;
  limbs(far, 11 * unit);

  // Torso, head and near-side limbs. Flat colour, no glow.
  ctx.strokeStyle = colors.stroke;
  const shoulder = px(landmarks, near.shoulder, o);
  const hip = px(landmarks, near.hip, o);
  const ear = px(landmarks, near.ear, o);
  ctx.lineWidth = 24 * unit;
  line(ctx, hip, shoulder);
  ctx.lineWidth = 9 * unit;
  line(ctx, shoulder, ear);
  limbs(near, 13 * unit);

  if (ear) {
    ctx.fillStyle = colors.stroke;
    ctx.beginPath();
    ctx.arc(ear.x, ear.y, 15 * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  // Joint markers on the near side.
  ctx.fillStyle = STAGE.joint;
  for (const index of [near.ankle, near.knee, near.hip, near.shoulder, near.elbow, near.wrist]) {
    const p = px(landmarks, index, o);
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5 * unit, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function jointPosition(landmarks: readonly PoseLandmark[], side: BodySide, joint: OverlayJoint, o: DrawOptions): Px | null {
  const s = sideIndices(side);
  switch (joint) {
    case "knee":
      return px(landmarks, s.knee, o);
    case "elbow":
      return px(landmarks, s.elbow, o);
    case "hip":
      return px(landmarks, s.hip, o);
    case "shoulder":
      return px(landmarks, s.shoulder, o);
    case "neck": {
      const shoulder = px(landmarks, s.shoulder, o);
      const ear = px(landmarks, s.ear, o);
      if (!shoulder || !ear) return shoulder ?? ear;
      return { x: (shoulder.x + ear.x) / 2, y: (shoulder.y + ear.y) / 2 };
    }
  }
}

function callout(ctx: CanvasRenderingContext2D, at: Px, text: string, color: string, o: DrawOptions, lift: number): void {
  const unit = o.height / 360;
  // The canvas is scaled to fit the page, so the size is worked out for the size it is seen at.
  const { clientWidth, clientHeight } = ctx.canvas;
  const scale = Math.min(clientWidth / o.width, clientHeight / o.height) || 1;
  const fontSize = Math.max(Math.ceil(12 / scale), Math.round(13 * unit));
  ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const textWidth = ctx.measureText(text).width;
  const padX = 6 * unit;
  const boxW = textWidth + padX * 2;
  const boxH = fontSize + 8 * unit;
  const x = Math.min(o.width - boxW - 4, Math.max(4, at.x + 14 * unit));
  const y = Math.min(o.height - boxH - 4, Math.max(4, at.y - boxH / 2 + (lift ? Math.max(lift, boxH + 2) : 0)));

  ctx.strokeStyle = color;
  ctx.lineWidth = 2 * unit;
  ctx.beginPath();
  ctx.arc(at.x, at.y, 9 * unit, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = STAGE.calloutFill;
  ctx.strokeStyle = STAGE.calloutLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, boxW, boxH, 4 * unit);
  else ctx.rect(x, y, boxW, boxH);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + padX, y + boxH / 2);
}

/** Angle callouts at the two joints the active exercise's rules are judging. */
export function drawAngleOverlay(
  ctx: CanvasRenderingContext2D,
  landmarks: readonly PoseLandmark[],
  metrics: PoseMetrics,
  evaluation: FormEvaluation,
  o: DrawOptions
): void {
  if (!evaluation.measurable) return;
  const color = STATUS_COLORS[evaluation.status].text;
  const unit = o.height / 360;
  ctx.save();

  const primary = jointPosition(landmarks, metrics.side, evaluation.primaryJoint, o);
  if (primary && evaluation.primaryMetricValue !== null) {
    callout(ctx, primary, `${evaluation.primaryMetricLabel} ${Math.round(evaluation.primaryMetricValue)}°`, color, o, 0);
  }

  const secondary = jointPosition(landmarks, metrics.side, evaluation.secondaryJoint, o);
  if (secondary && evaluation.secondaryMetricValue !== null) {
    // If both callouts share a joint, stack the second one underneath.
    const sameJoint = evaluation.secondaryJoint === evaluation.primaryJoint;
    callout(
      ctx,
      secondary,
      `${evaluation.secondaryMetricLabel} ${Math.round(evaluation.secondaryMetricValue)}°`,
      color,
      o,
      sameJoint ? 24 * unit : 0
    );
  }
  ctx.restore();
}
