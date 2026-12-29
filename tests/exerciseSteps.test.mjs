import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { EXERCISE_NAMES, flaggedJointLoadedBy } from "../src/lib/wger.ts";

test("exercise steps are held back when the exercise loads a flagged joint", () => {
  assert.equal(flaggedJointLoadedBy("Goblet squat", ["Right knee"]), "knee");
  assert.equal(flaggedJointLoadedBy("Barbell squat", ["left_knee"]), "knee");
  assert.equal(flaggedJointLoadedBy("Push-up", ["Shoulders"]), "shoulder");
  assert.equal(flaggedJointLoadedBy("Plank", ["Wrists"]), "wrist");
  assert.equal(flaggedJointLoadedBy("Kettlebell deadlift", ["Lower Back"]), "lower back");
  assert.equal(flaggedJointLoadedBy("Crunch", ["Neck"]), "neck");
});

test("exercise steps are shown when no flagged joint is loaded", () => {
  assert.equal(flaggedJointLoadedBy("Goblet squat", []), null);
  assert.equal(flaggedJointLoadedBy("Goblet squat", ["Shoulders"]), null);
  assert.equal(flaggedJointLoadedBy("Glute bridge", ["Right knee"]), null);
  assert.equal(flaggedJointLoadedBy("Push-up", ["Right knee"]), null);
  assert.equal(flaggedJointLoadedBy("Not an exercise", ["Right knee"]), null);
});

test("every exercise in the load table is on the pinned list, and the report screen uses the check", () => {
  const source = readFileSync("src/lib/wger.ts", "utf8");
  const table = source.slice(source.indexOf("const LOADS"), source.indexOf("};", source.indexOf("const LOADS")));
  for (const [, name] of table.matchAll(/"([A-Z][^"]+)"/g)) assert.ok(EXERCISE_NAMES.includes(name), name);
  const screen = readFileSync("src/components/ReportDashboard.tsx", "utf8");
  assert.match(screen, /flaggedJointLoadedBy\(name, injuryFlags\)/);
});
