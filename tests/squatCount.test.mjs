import assert from "node:assert/strict";
import { test } from "node:test";
import { computePoseMetrics, LANDMARK_COUNT, LM } from "../src/lib/pose/angles.ts";
import { demoLandmarks } from "../src/lib/pose/demo.ts";
import { createRepCounter, restartCount, updateRepCounter } from "../src/lib/pose/repCounter.ts";
import { evaluatePose } from "../src/lib/pose/rules.ts";

const ASPECT = 3 / 4; // an upright phone
const FRAME_MS = 50;

/** Someone facing the camera. All heights are fractions of the picture; `ankle` above 1 is below its edge. */
function front({ shoulder, hip, knee, ankle, width = 0.15, kneeShift = 0 }) {
  const lm = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.2, visibility: 1 }));
  for (const [side, dir] of [["left", 1], ["right", -1]]) {
    const put = (joint, y, x) => (lm[LM[side + joint]] = { x: 0.5 + (dir * x) / ASPECT, y, visibility: 1 });
    put("Shoulder", shoulder, width / 2);
    put("Hip", hip, width / 3);
    put("Knee", knee, width / 3 + kneeShift);
    put("Ankle", ankle, width / 3);
  }
  return lm;
}
const STAND = front({ shoulder: 0.33, hip: 0.55, knee: 0.75, ankle: 0.93 });
// At the bottom the knees point at the camera, so hip, knee and ankle line up like a straight leg.
const BOTTOM = front({ shoulder: 0.6, hip: 0.9, knee: 1.09, ankle: 1.28, width: 0.21 });
const blend = (a, b, t) => a.map((p, i) => ({ x: p.x + (b[i].x - p.x) * t, y: p.y + (b[i].y - p.y) * t, visibility: 1 }));

/** Plays [landmarks or function of 0..1, milliseconds] parts and returns the final counter. */
function play(parts, flags = [], counter = createRepCounter("Squat")) {
  let now = (counter.lastTimestampMs ?? 0) + 1;
  for (const [pose, ms] of parts)
    for (let t = 0; t < ms; t += FRAME_MS, now += FRAME_MS) {
      const metrics = computePoseMetrics(typeof pose === "function" ? pose(t / ms) : pose, ASPECT);
      const e = evaluatePose("Squat", metrics, flags);
      counter = updateRepCounter(counter, { metrics, status: e.status, measurable: e.measurable, nowMs: now });
    }
  return counter;
}
const down = [(t) => blend(STAND, BOTTOM, t), 700];
const up = [(t) => blend(BOTTOM, STAND, t), 700];
const squat = [down, [BOTTOM, 300], up, [STAND, 300]];

test("squats facing the camera count, even when the feet leave the picture at the bottom", () => {
  assert.equal(play([[STAND, 800], ...squat, ...squat, ...squat]).reps, 3);
});

test("the first rep right after a reset counts", () => {
  const before = play([[STAND, 800], ...squat]);
  const after = restartCount(before);
  assert.equal(after.reps, 0);
  assert.equal(play(squat, [], after).reps, 1);
});

test("a front-on squat has no made-up knee angle", () => {
  assert.equal(play([[STAND, 800], ...squat]).lastRep.bottomAngle, null);
});

test("sitting still counts nothing while the model guesses hidden legs", () => {
  let n = 0;
  const jitter = () => {
    const bent = Math.floor(n++ / 10) % 2 === 0; // half a second bent, half a second straight
    return front({ shoulder: 0.63, hip: 0.95, knee: bent ? 0.8 : 1.2, ankle: bent ? 1.0 : 1.42, width: 0.22, kneeShift: bent ? 0.1 : 0 });
  };
  assert.equal(play([[jitter, 10_000]]).reps, 0, "sitting from the start");
  assert.equal(play([[STAND, 800], down, [jitter, 10_000]]).reps, 0, "sitting down after standing");
  assert.equal(play([[STAND, 800], down, [jitter, 10_000], up, [STAND, 300]]).reps, 1, "one stand-up");
});

test("standing up to begin, and picking up the phone, count nothing", () => {
  assert.equal(play([[BOTTOM, 800], up, [STAND, 1000]]).reps, 0);
  const close = front({ shoulder: 0.93, hip: 1.55, knee: 2.0, ankle: 2.4, width: 0.45 });
  assert.equal(play([[STAND, 800], [(t) => blend(STAND, close, t), 800], [close, 2000]]).reps, 0);
});

test("stepping nearer to the camera is a new place to stand, not a rep", () => {
  const nearer = front({ shoulder: 0.2, hip: 0.56, knee: 0.8, ankle: 1.0, width: 0.25 });
  assert.equal(play([[STAND, 800], [(t) => blend(STAND, nearer, t), 1000], [nearer, 1500]]).reps, 0);
});

/** A simple body in 3D seen by a phone: `turn` 0 is side-on and 90 faces it, `knee` is the true knee angle. */
function seen({ knee, turn, height = 0.8, away = 2.7 }) {
  const rad = Math.PI / 180;
  const bend = 180 - knee;
  const shin = bend * 0.38 * rad;
  const thigh = bend * 0.62 * rad;
  const lean = bend * 0.4 * rad;
  const kneeAt = [0.42 * Math.sin(shin), 0.08 + 0.42 * Math.cos(shin)];
  const hipAt = [kneeAt[0] - 0.42 * Math.sin(thigh), kneeAt[1] + 0.42 * Math.cos(thigh)];
  const shoulderAt = [hipAt[0] + 0.5 * Math.sin(lean), hipAt[1] + 0.5 * Math.cos(lean)];
  const lm = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.2, visibility: 1 }));
  for (const [side, dir] of [["left", 1], ["right", -1]])
    for (const [joint, [forward, up], out] of [["Shoulder", shoulderAt, 0.18], ["Hip", hipAt, 0.1], ["Knee", kneeAt, 0.16 + bend * 0.0012], ["Ankle", [0, 0.08], 0.16]]) {
      const towards = forward * Math.sin(turn * rad) + dir * out * Math.cos(turn * rad);
      const across = forward * Math.cos(turn * rad) - dir * out * Math.sin(turn * rad);
      const zoom = 0.83 / (away - towards);
      lm[LM[side + joint]] = { x: 0.5 + (across * zoom) / ASPECT, y: 0.5 - (up - height) * zoom, visibility: 1 };
    }
  return lm;
}
const reps = (n, knee, view, ms = 2500) => Array.from({ length: n }, () => [(t) => seen({ ...view, knee: 172 - ((172 - knee) * (1 - Math.cos(2 * Math.PI * t))) / 2 }), ms]);

test("squats count at every angle to the phone, fast and slow", () => {
  for (const turn of [0, 30, 45, 60, 90])
    for (const height of [0.8, 1.3])
      for (const ms of [1500, 2500, 4000]) {
        const view = { turn, height };
        assert.equal(play([[seen({ ...view, knee: 172 }), 800], ...reps(5, 72, view, ms)]).reps, 5, `turned ${turn}, phone at ${height} m, ${ms} ms`);
      }
});

test("the shallow squat advised for a flagged knee counts, from the side and facing the phone", () => {
  for (const turn of [0, 90]) assert.equal(play([[seen({ turn, knee: 172 }), 800], ...reps(5, 97, { turn })], ["Right Knee"]).reps, 5, `turned ${turn}`);
});

test("walking up to a phone at chest height and back counts nothing", () => {
  const at = (away) => seen({ knee: 172, turn: 90, height: 1.3, away });
  assert.equal(play([[at(2.7), 800], [(t) => at(2.7 - 2.1 * t), 2000], [at(0.6), 3000], [(t) => at(0.6 + 2.1 * t), 2000], [at(2.7), 1200]]).reps, 0);
});

test("a short dip and hips out of sight count nothing", () => {
  const dip = front({ shoulder: 0.36, hip: 0.58, knee: 0.76, ankle: 0.93 });
  assert.equal(play([[STAND, 800], [dip, 600], [STAND, 600]]).reps, 0);
  assert.equal(play([[STAND, 800], down, [null, 1500], [STAND, 600]]).reps, 0);
});

test("advice asks for what is missing, and never judges depth from the front", () => {
  const see = (lm) => evaluatePose("Squat", computePoseMetrics(lm, ASPECT), ["Right Knee"]);
  assert.equal(see(STAND).cueKey, "turn_side_on");
  assert.match(see(BOTTOM).formHint, /feet/);
  assert.equal(see(null).cueKey, "body_not_visible");
  for (const lm of [STAND, BOTTOM, null]) {
    assert.equal(see(lm).measurable, false);
    assert.equal(see(lm).primaryMetricValue, null);
  }
});

test("side-on squats still count with their true depth", () => {
  let counter = createRepCounter("Squat");
  for (let ms = 1; ms <= 12_500; ms += FRAME_MS) {
    const metrics = computePoseMetrics(demoLandmarks("Squat", "good", ms, [], ASPECT), ASPECT);
    const e = evaluatePose("Squat", metrics, []);
    counter = updateRepCounter(counter, { metrics, status: e.status, measurable: e.measurable, nowMs: ms });
  }
  assert.equal(counter.reps, 3);
  assert.ok(Math.abs(counter.lastRep.bottomAngle - 85) < 3, String(counter.lastRep.bottomAngle));
});
