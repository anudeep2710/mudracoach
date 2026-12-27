import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNote } from "../src/lib/noteParser.ts";

const sets = (note) => parseNote(note).sets.map((s) => `${s.sets}x${s.reps} ${s.exercise}`);
const sore = (note) => parseNote(note).soreJoints;

test("sets", () => {
  for (const [note, want] of [
    ["3 sets of 12 squats. Right knee felt stiff on the last set.", ["3x12 Squat"]],
    ["3x12 squats", ["3x12 Squat"]],
    ["3 × 12 push-ups", ["3x12 Pushup"]],
    ["did 4 X 10 Push ups and 20 lunges", ["4x10 Pushup", "1x20 Lunge"]],
    ["15 squats", ["1x15 Squat"]],
    ["12 reps of goblet squats", ["1x12 Goblet squat"]],
    ["squats 3x12", ["3x12 Squat"]],
    ["three sets of twelve squats", ["3x12 Squat"]],
    ["5 surya namaskar", ["1x5 Surya Namaskar"]],
    ["2 sets of 10 glute bridges, 3 x 8 bench press", ["2x10 Glute bridge", "3x8 Bench press"]],
    ["3x12 squats 3x10 lunges", ["3x12 Squat", "3x10 Lunge"]],
    ["bench press 3x60 kg", []], ["3 x 12 kg", []], ["squats felt good", []], ["Skipped 3x12 squats", []],
    ["Tomorrow 3x12 squats", []], ["0 squats", []], ["99 x 12 squats", []], ["", []],
    ["Squats 3x12, pushups 3x10", ["3x12 Squat", "3x10 Pushup"]], ["Squats 3x12 pushups 3x10", ["3x12 Squat", "3x10 Pushup"]],
    ["15 squats, 3x10 pushups", ["1x15 Squat", "3x10 Pushup"]], ["20 lunges 4x10 pushups", ["1x20 Lunge", "4x10 Pushup"]],
    ["Pushups 20, squats 30", []], ["20 किलो barbell squat", []], ["30 सेकंड plank", []], ["आज 3x12 squats किए", ["3x12 Squat"]],
    ["twenty five squats", ["1x25 Squat"]], ["twenty-five squats", ["1x25 Squat"]], ["one hundred and twenty squats", []], ["1,200 squats", []],
    ["3 sets of 12-15 squats", []], ["3-4 sets of 12 squats", []], ["12 to 15 squats", []], ["15 squats, rest, 15 squats", ["2x15 Squat"]],
    ["Yesterday I did 3x12 squats", []], ["Tomorrow, 3x12 squats", []], ["goal is 50 pushups", []], ["I should do 20 squats", []], ["कल 3x12 squats", []],
  ]) assert.deepEqual(sets(note), want, note);
});

test("sore joints", () => {
  for (const [note, want] of [
    ["Right knee felt stiff on the last set", ["Right Knee"]],
    ["my knees are sore", ["Right Knee", "Left Knee"]],
    ["left knee hurts, lower back tight", ["Left Knee", "Lower Back"]],
    ["knee and shoulders are sore", ["Shoulders", "Right Knee", "Left Knee"]],
    ["neck is stiff and wrists ache", ["Neck", "Wrists"]],
    ["right knee sore and back is fine", ["Right Knee"]],
    ["Right knee sore, no back pain", ["Right Knee"]],
    ["back pain today", ["Lower Back"]],
    ["kamar mein dard", ["Lower Back"]],
    ["कमर में दर्द है", ["Lower Back"]],
    ["right and left knee sore", ["Right Knee", "Left Knee"]], ["both knees hurt", ["Right Knee", "Left Knee"]],
    ["no knee pain", []], ["shoulders felt strong", []], ["knee pain is gone", []], ["pain free wrists", []],
    ["came back sore", []], ["upper back sore", []], ["knee didn't hurt", []], ["quads sore", []],
  ]) assert.deepEqual(sore(note).sort(), [...want].sort(), note);
});
