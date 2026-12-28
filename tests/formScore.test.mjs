import assert from "node:assert/strict";
import { test } from "node:test";
import { measuredFormScore, NO_FORM, savedText, stepFormTally } from "../src/hooks/useCoach.ts";
import { createSetStats, stepSetStats } from "../src/lib/pose/setStats.ts";
import { initialTelemetry } from "../src/lib/pose/telemetry.ts";

/** Plays readings 200 ms apart, each [reps, faults, tracked], and returns the score. */
function score(exercise, readings) {
  let stats = createSetStats("Squat");
  let tally = NO_FORM;
  let pose;
  readings.forEach(([reps, faults = [], tracked = true], i) => {
    pose = { ...initialTelemetry(exercise, "live"), reps, faults, tracked, status: faults.length || !tracked ? "drift" : "good" };
    const next = stepSetStats(stats, pose, i * 200);
    tally = stepFormTally(tally, stats, next, pose);
    stats = next;
  });
  return measuredFormScore(tally, pose);
}
const many = (n, reading) => Array.from({ length: n }, () => reading);
const DEEP = ["squat_too_deep"];
const BOTH = ["squat_too_deep", "squat_back_rounding"];

test("the score is the share of reps without a form problem", () => {
  const clean = (n) => [...many(5, [n]), [n + 1]];
  const bad = (n, faults) => [...many(5, [n, faults]), [n + 1]];
  assert.equal(score("Squat", [...clean(0), ...clean(1), ...clean(2)]), 100);
  assert.equal(score("Squat", [...clean(0), ...bad(1, DEEP), ...clean(2)]), 67);
  assert.equal(score("Squat", [...clean(0), ...bad(1, BOTH), ...clean(2)]), 67); // two problems, still one rep
  assert.equal(score("Squat", bad(0, DEEP)), 0);
});

test("reps that could not be judged give no score, and the walk into the picture does not count", () => {
  assert.equal(score("Squat", [...many(5, [0, [], false]), [1, [], false], ...many(5, [1, [], false]), [2, [], false]]), null);
  assert.equal(score("Squat", [...many(40, [0, [], false]), ...many(5, [0]), [1]]), 100);
});

test("a count that starts again starts the score again", () => {
  assert.equal(score("Squat", [...many(5, [0, DEEP]), [1], [0], ...many(5, [0]), [1]]), 100);
});

test("a hold is scored by its time in good form", () => {
  const slouch = ["desk_slouching"];
  assert.equal(score("Desk Posture", [...many(31, [0]), ...many(10, [0, slouch])]), 75);
  assert.equal(score("Desk Posture", many(50, [0, [], false])), null);
});

test("the message after a save says what was saved", () => {
  assert.equal(savedText({ exercise: "Squat", reps: 3, holdSeconds: 0 }), "Saved 3 reps");
  assert.equal(savedText({ exercise: "Pushup", reps: 1, holdSeconds: 0 }), "Saved 1 rep");
  assert.equal(savedText({ exercise: "Desk Posture", reps: 0, holdSeconds: 45 }), "Saved 45 seconds");
});
