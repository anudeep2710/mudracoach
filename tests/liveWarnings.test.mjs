import assert from "node:assert/strict";
import { test } from "node:test";
import { INDIAN_LANGUAGES, isEnglish } from "../src/lib/languages.ts";
import { computePoseMetrics, EMPTY_METRICS, LANDMARK_COUNT, LM } from "../src/lib/pose/angles.ts";
import { CUE_TEXT, cueTextFor } from "../src/lib/pose/cueText.ts";
import { demoLandmarks } from "../src/lib/pose/demo.ts";
import { createDriftState, stepDrift } from "../src/lib/pose/drift.ts";
import { createRepCounter, updateRepCounter } from "../src/lib/pose/repCounter.ts";
import { CUE_TEXT_EN, evaluatePose } from "../src/lib/pose/rules.ts";
import { isSpeakable, keepsMeaning } from "../src/lib/coachLines.ts";
import { clipUrlFor } from "../src/lib/voiceClips.ts";

const ASPECT = 4 / 3;

/** Someone at a desk facing the webcam, hips below the picture. Points are [x, y] in picture heights. */
function atDesk(change = {}) {
  const points = {
    nose: [0.667, 0.32], leftEar: [0.74, 0.3], rightEar: [0.594, 0.3], leftShoulder: [0.86, 0.6], rightShoulder: [0.474, 0.6],
    leftElbow: [0.92, 0.88], rightElbow: [0.41, 0.88], leftWrist: [0.8, 0.9], rightWrist: [0.53, 0.9], leftHip: [0.78, 1.2], rightHip: [0.55, 1.2], ...change,
  };
  const lm = Array.from({ length: LANDMARK_COUNT }, () => ({ x: 0.5, y: 0.5, visibility: 0 }));
  for (const [name, [x, y]] of Object.entries(points)) lm[LM[name]] = { x: x / ASPECT, y, visibility: 1 };
  return lm;
}
/** Turns the head around the middle of the ears. */
const rolled = (deg) => {
  const r = (deg * Math.PI) / 180;
  const turn = ([x, y]) => [0.667 + (x - 0.667) * Math.cos(r) - (y - 0.3) * Math.sin(r), 0.3 + (x - 0.667) * Math.sin(r) + (y - 0.3) * Math.cos(r)];
  return { nose: turn([0.667, 0.32]), leftEar: turn([0.74, 0.3]), rightEar: turn([0.594, 0.3]) };
};
const desk = (change, flags = []) => evaluatePose("Desk Posture", computePoseMetrics(atDesk(change), ASPECT), flags);

test("facing the camera and sitting straight is good, not a head pushed forward", () => {
  const e = desk();
  assert.equal(e.status, "good", e.formHint);
  assert.ok(e.measurable && e.advisory);
});

test("small everyday unevenness at a desk is not a mistake", () => {
  assert.equal(desk({ leftShoulder: [0.86, 0.52] }).status, "good"); // about 12 degrees off level
});

test("facing the camera, each body part gets its own warning", () => {
  const cases = {
    desk_hand_raised: { rightWrist: [0.36, 0.55] },
    desk_looking_up: { nose: [0.667, 0.25] },
    desk_looking_down: { nose: [0.667, 0.39] },
    desk_head_turned: { nose: [0.767, 0.32] },
    desk_head_tilted: rolled(22),
    desk_shoulders_uneven: { leftShoulder: [0.86, 0.48] },
    desk_leaning_side: { leftHip: [0.6, 0.98], rightHip: [0.4, 0.98] },
  };
  for (const [cue, change] of Object.entries(cases)) assert.equal(desk(change).cueKey, cue, cue);
  assert.equal(desk({ nose: [0.667, 0.1], leftEar: [0.74, -0.1], rightEar: [0.594, -0.1] }).measurable, true);
  assert.equal(desk({ nose: [0.667, -0.1], leftEar: [0.74, -0.12], rightEar: [0.594, -0.12] }).cueKey, "body_not_visible");
});

test("side-on, a head thrown back is not called a head pushed forward", () => {
  const lm = demoLandmarks("Desk Posture", "good", 0, [], ASPECT);
  for (const i of [LM.leftEar, LM.rightEar, LM.nose]) lm[i] = { ...lm[i], x: lm[i].x - 0.075 };
  assert.equal(evaluatePose("Desk Posture", computePoseMetrics(lm, ASPECT), []).cueKey, "desk_looking_up");
});

test("head, hands and arms are checked in the other three", () => {
  const of = (exercise, m) => evaluatePose(exercise, { ...EMPTY_METRICS, ...m }, []).cueKey;
  const squat = { legDrop: 0.4, kneeAngle: 110, backAngle: 75 };
  assert.equal(of("Squat", { ...squat, neckBend: 120 }), "head_out_of_line");
  assert.equal(of("Squat", { ...squat, neckBend: 150 }), "good_form");
  const plank = { bodyLineAngle: 175, bodyInclination: 15, elbowAngle: 170, torsoLean: 75 };
  assert.equal(of("Pushup", { ...plank, neckBend: 120 }), "head_out_of_line");
  assert.equal(of("Pushup", { ...plank, armLean: 45 }), "pushup_hands_position");
  assert.equal(of("Pushup", { ...plank, armLean: 45, elbowAngle: 100 }), "good_form");
  assert.equal(of("Surya Namaskar", { ...plank, neckBend: 120 }), "head_out_of_line");
  const stand = { bodyInclination: 88, torsoLean: 4, handAboveHead: true };
  assert.equal(of("Surya Namaskar", { ...stand, elbowAngle: 110 }), "surya_arms_bent");
  assert.equal(of("Surya Namaskar", { ...stand, elbowAngle: 170 }), "good_form");
  assert.equal(of("Surya Namaskar", { ...stand, elbowAngle: 80, handAboveHead: false }), "good_form");
});

/** Plays frames through the timing: `at(ms)` gives what is seen. Returns [ms, cue] for each warning. */
function warnings(exercise, at, forMs) {
  let state = createDriftState();
  const said = [];
  let recovered = 0;
  for (let ms = 1; ms <= forMs; ms += 33) {
    const step = stepDrift(state, { exercise, nowMs: ms, ...at(ms) });
    state = step.state;
    if (step.fire) said.push([ms, step.cueKey]);
    if (step.recovered) recovered += 1;
  }
  return { said, recovered };
}
const good = { measurable: true, bad: false, cueKey: "good_form" };
const bad = (cueKey) => ({ measurable: true, bad: true, cueKey });

test("bad form in the demo is warned about in every exercise, at an easy and a fast pace", () => {
  for (const exercise of ["Squat", "Pushup", "Surya Namaskar", "Desk Posture"])
    for (const pace of [1, 1.6]) {
      if (exercise === "Surya Namaskar" && pace > 1) continue; // its demo plank is then held for 0.2 s only
      const { said } = warnings(exercise, (ms) => {
        const e = evaluatePose(exercise, computePoseMetrics(demoLandmarks(exercise, "drift", ms * pace, [], ASPECT), ASPECT), []);
        return { measurable: e.measurable, bad: e.status !== "good", cueKey: e.cueKey };
      }, 9000);
      assert.ok(said.length >= 1, `${exercise} at ${pace}`);
    }
});

test("a mistake is named within half a second, and a flicker is not", () => {
  const { said } = warnings("Desk Posture", () => bad("desk_slouching"), 1000);
  assert.ok(said[0][0] <= 550, String(said));
  assert.equal(warnings("Squat", (ms) => (ms % 1000 < 100 ? bad("squat_too_deep") : good), 9000).said.length, 0);
});

test("a second mistake does not wait for the first one's pause", () => {
  const { said } = warnings("Desk Posture", (ms) => bad(ms < 1500 ? "desk_slouching" : "desk_head_tilted"), 3500);
  assert.deepEqual(said.map(([, cue]) => cue), ["desk_slouching", "desk_head_tilted"]);
  assert.ok(said[1][0] < 2300);
});

test("two mistakes that keep swapping are still named", () => {
  const swap = (ms) => bad(ms % 600 < 300 ? "desk_slouching" : "desk_neck_forward");
  const { said } = warnings("Desk Posture", swap, 3000);
  assert.ok(said.length >= 1 && said[0][0] <= 1600, String(said));
});

test("the same mistake left as it is, is repeated less and less often", () => {
  const { said } = warnings("Desk Posture", () => bad("desk_slouching"), 45_000);
  const gaps = said.slice(1).map(([ms], i) => Math.round((ms - said[i][0]) / 1000));
  assert.deepEqual(gaps, [4, 8, 16, 16]);
});

test("looking at the keyboard for a moment is not a mistake", () => {
  assert.equal(warnings("Desk Posture", (ms) => (ms % 4000 < 2000 ? bad("desk_looking_down") : good), 20_000).said.length, 0);
  assert.equal(warnings("Desk Posture", () => bad("desk_looking_down"), 4000).said.length, 1);
});

test("someone facing the camera or out of view is told so, twice at most", () => {
  const front = { measurable: false, bad: true, cueKey: "turn_side_on" };
  assert.equal(warnings("Squat", () => front, 90_000).said.length, 2);
  assert.equal(warnings("Squat", () => front, 2000).said.length, 0);
});

test("a correction ends once, after good form has held", () => {
  assert.equal(warnings("Desk Posture", (ms) => (ms < 1000 ? bad("desk_slouching") : ms < 1200 || ms > 1400 ? good : bad("desk_slouching")), 5000).recovered, 1);
});

test("every cue has a speakable sentence of its own in all ten Indian languages and English", () => {
  const keys = Object.keys(CUE_TEXT_EN).sort();
  for (const { code } of INDIAN_LANGUAGES) {
    assert.deepEqual(Object.keys(CUE_TEXT[code]).sort(), keys, code);
    const texts = Object.values(CUE_TEXT[code]);
    assert.equal(new Set(texts).size, texts.length, `${code} repeats a sentence`);
    for (const text of texts) assert.ok((isEnglish(code) ? /^[A-Z][A-Za-z ,]+\.$/.test(text) : isSpeakable(text)) && text.length < 90, `${code}: ${text}`);
  }
});

test("a clip is used only while it says what the table says", () => {
  const text = cueTextFor("desk_slouching", "te-IN");
  assert.equal(clipUrlFor("desk_slouching", "te-IN", { "te-IN/desk_slouching": text }), "/voice/te-IN/desk_slouching.mp3");
  assert.equal(clipUrlFor("desk_slouching", "te-IN", { "te-IN/desk_slouching": "old words" }), null);
  assert.equal(clipUrlFor("desk_slouching", "hi-IN", { "te-IN/desk_slouching": text }), null);
});

test("a tip whose translation changed the meaning is refused", () => {
  const neck = "desk_neck_forward";
  assert.equal(keepsMeaning("Bring your head back over your shoulders.", neck), true);
  assert.equal(keepsMeaning("Turn your head onto your shoulders.", neck), false);
  assert.equal(keepsMeaning("Turn your head back.", neck), false);
  const squat = "squat_too_deep";
  assert.equal(keepsMeaning("Sit further forward.", squat), false);
  assert.equal(keepsMeaning("Rise up a little.", squat), true);
});

test("a hand above the top edge of the picture is a raised hand", () => {
  assert.equal(desk({ rightElbow: [0.36, 0.34], rightWrist: [0.36, -0.05] }).cueKey, "desk_hand_raised");
});

test("facing the camera with a stretched neck, the head is still checked", () => {
  const up = (p) => Object.fromEntries(Object.entries(p).map(([k, [x, y]]) => [k, [x, y - 0.05]]));
  assert.equal(desk(up(rolled(22))).cueKey, "desk_head_tilted");
  assert.equal(desk(up({ nose: [0.767, 0.32], leftEar: [0.74, 0.3], rightEar: [0.594, 0.3] })).cueKey, "desk_head_turned");
});

test("upward dog is not a sagging plank, and a sagging plank still is", () => {
  const floor = (bodyLineAngle) => evaluatePose("Surya Namaskar", { ...EMPTY_METRICS, bodyLineAngle, bodyInclination: 30, torsoLean: 40, hipSag: 0.1 }, []).cueKey;
  assert.equal(floor(129), "good_form");
  assert.equal(floor(153), "surya_plank_sagging");
});

test("two mistakes at once are both named", () => {
  const both = { ...bad("desk_neck_forward"), faults: ["desk_neck_forward", "desk_slouching"] };
  assert.deepEqual(warnings("Desk Posture", () => both, 3500).said.map(([, cue]) => cue), ["desk_neck_forward", "desk_slouching"]);
  const e = evaluatePose("Desk Posture", { ...EMPTY_METRICS, neckLean: 35, torsoLean: 26 }, []);
  assert.deepEqual(e.faults, ["desk_neck_forward", "desk_slouching"]);
});

test("a glance at the keyboard pauses the desk hold and does not end it", () => {
  let c = createRepCounter("Desk Posture");
  const run = (ms, from, status) => { for (let t = from; t < from + ms; t += 33) c = updateRepCounter(c, { metrics: EMPTY_METRICS, status, measurable: true, graceMs: 3500, nowMs: t }); };
  run(10_000, 0, "good");
  run(1900, 10_000, "drift");
  assert.ok(c.holdMs > 9000);
  run(2500, 11_900, "drift");
  assert.equal(c.holdMs, 0);
});

test("the normal lean of a squat is not a mistake", () => {
  const at = (backAngle) => evaluatePose("Squat", { ...EMPTY_METRICS, legDrop: 0.4, kneeAngle: 80, backAngle }, []).cueKey;
  assert.equal(at(55), "good_form");
  assert.equal(at(45), "squat_back_rounding");
});
