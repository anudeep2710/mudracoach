import assert from "node:assert/strict";
import { test } from "node:test";
import { dailyTarget, suggestedTarget, targetProgress } from "../src/lib/dailyTarget.ts";

test("every level and goal gives a sensible target", () => {
  for (const goal of ["build_strength", "lose_fat", "improve_mobility", "rehab_recovery", "general_fitness"]) {
    const [b, i, a] = ["beginner", "intermediate", "advanced"].map((l) => suggestedTarget(l, goal));
    assert.ok(b.sets >= 1 && b.reps >= 5 && b.reps < i.reps && i.reps < a.reps, goal);
  }
  assert.deepEqual(suggestedTarget("beginner", "general_fitness"), { sets: 3, reps: 30 });
  assert.deepEqual(suggestedTarget("???", "???"), { sets: 3, reps: 30 });
});

test("the user's own numbers win, one at a time, and bad ones are ignored", () => {
  const base = { experienceLevel: "beginner", fitnessGoal: "general_fitness" };
  assert.deepEqual(dailyTarget(base), { sets: 3, reps: 30, custom: false });
  assert.deepEqual(dailyTarget({ ...base, dailyTargetSets: 6 }), { sets: 6, reps: 30, custom: true });
  assert.deepEqual(dailyTarget({ ...base, dailyTargetSets: 0, dailyTargetReps: NaN }), { sets: 3, reps: 30, custom: false });
});

test("only today's sets count, by the local day", () => {
  const now = new Date(2026, 11, 27, 9, 0);
  const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).toISOString();
  const p = targetProgress({ sets: 4, reps: 40, custom: false }, [
    { reps: 10, createdAt: at(27, 0, 1) }, { reps: 0, createdAt: at(27, 8) }, { reps: 99, createdAt: at(26, 23, 59) }, { reps: 5, createdAt: "bad" },
  ], now);
  assert.equal(p.setsDone, 2);
  assert.equal(p.repsDone, 10);
  assert.equal(p.percent, 37);
  assert.equal(p.complete, false);
});

test("one part over its goal cannot hide the other", () => {
  const now = new Date();
  const p = targetProgress({ sets: 2, reps: 100, custom: false }, Array(6).fill({ reps: 0, createdAt: now.toISOString() }), now);
  assert.equal(p.percent, 50);
  assert.equal(p.complete, false);
  assert.equal(targetProgress({ sets: 1, reps: 10, custom: false }, [{ reps: 10, createdAt: now.toISOString() }], now).percent, 100);
});
