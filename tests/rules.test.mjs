import assert from "node:assert/strict";
import { test } from "node:test";
import { computePoseMetrics, EMPTY_METRICS } from "../src/lib/pose/angles.ts";
import { demoLandmarks } from "../src/lib/pose/demo.ts";
import { createRepCounter, updateRepCounter } from "../src/lib/pose/repCounter.ts";
import { CUE_TEXT_EN, evaluatePose, EXERCISES, parseInjuryFlags } from "../src/lib/pose/rules.ts";

const FLAGS = ["Right Knee", "Left Knee", "Lower Back", "Shoulders", "Wrists", "Neck"];
const subsets = Array.from({ length: 64 }, (_, bits) => FLAGS.filter((_, i) => bits & (1 << i)));

test("each Profile flag sets its own switch and no other", () => {
  const keys = ["rightKnee", "leftKnee", "lowerBack", "shoulders", "wrists", "neck"];
  FLAGS.forEach((flag, i) => {
    const on = Object.entries(parseInjuryFlags([flag])).filter(([, v]) => v).map(([k]) => k);
    assert.deepEqual(on, [keys[i]], flag);
  });
  assert.ok(!Object.values(parseInjuryFlags(["Upper Back", "", null])).some(Boolean));
});

const pushup = (elbowAngle, flags) => evaluatePose("Pushup", { ...EMPTY_METRICS, bodyLineAngle: 176, bodyInclination: 15, elbowAngle }, flags);
const desk = (m, flags) => evaluatePose("Desk Posture", { ...EMPTY_METRICS, neckLean: 10, torsoLean: 3, shoulderSymmetry: 100, ...m }, flags);

test("neck: a tilt that is fine for others is a drift when flagged", () => {
  assert.equal(desk({ neckLean: 22 }, []).status, "good");
  const f = desk({ neckLean: 22 }, ["Neck"]);
  assert.equal(f.status, "drift");
  assert.equal(f.cueKey, "desk_neck_forward");
  assert.equal(f.personalized, true);
  assert.equal(desk({ neckLean: 33 }, ["Neck"]).status, "alert");
});

test("shoulders: stricter level at the desk and a shallower pushup", () => {
  assert.equal(desk({ shoulderSymmetry: 89 }, []).status, "good");
  assert.equal(desk({ shoulderSymmetry: 89 }, ["Shoulders"]).cueKey, "desk_shoulders_uneven");
  assert.equal(pushup(80, []).status, "good");
  assert.equal(pushup(80, ["Shoulders"]).cueKey, "pushup_shoulder_depth");
  assert.equal(pushup(70, ["Shoulders"]).status, "alert");
  assert.equal(pushup(92, ["Shoulders"]).status, "good");
});

test("wrists: a reminder on Pushup only, and never a form fault", () => {
  const f = pushup(80, ["Wrists"]);
  assert.match(f.advisory, /wrist/i);
  assert.equal(f.status, "good");
  assert.equal(pushup(80, []).advisory, null);
  assert.equal(evaluatePose("Squat", EMPTY_METRICS, ["Wrists"]).advisory, null);
});

test("the good demo figure stays good and keeps counting for every mix of flags", () => {
  for (const flags of subsets)
    for (const exercise of EXERCISES) {
      let counter = createRepCounter(exercise);
      for (let ms = 0; ms <= 17_000; ms += 33) {
        const metrics = computePoseMetrics(demoLandmarks(exercise, "good", ms, flags, 16 / 9), 16 / 9);
        const e = evaluatePose(exercise, metrics, flags);
        const at = `${exercise} [${flags}] at ${ms} ms: ${e.formHint}`;
        assert.ok(e.measurable && e.status === "good", at);
        counter = updateRepCounter(counter, { metrics, status: e.status, measurable: e.measurable, nowMs: ms });
      }
      if (exercise === "Desk Posture") assert.ok(counter.holdMs > 15_000);
      else assert.ok(counter.reps >= 2, `${exercise} [${flags}] counted ${counter.reps}`);
    }
});

test("the drift demo shows a fault for every mix of flags", () => {
  for (const flags of subsets)
    for (const exercise of EXERCISES) {
      let bad = false;
      for (let ms = 0; ms <= 8000 && !bad; ms += 100) {
        const metrics = computePoseMetrics(demoLandmarks(exercise, "drift", ms, flags, 16 / 9), 16 / 9);
        bad = evaluatePose(exercise, metrics, flags).status !== "good";
      }
      assert.ok(bad, `${exercise} [${flags}]`);
    }
});

test("cue wording is calm", () => {
  for (const text of Object.values(CUE_TEXT_EN)) assert.ok(!text.includes("!"), text);
});
