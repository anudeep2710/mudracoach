import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanLines } from "../src/lib/coachLines.ts";
import { SUPPORTED_LANGUAGE_CODES } from "../src/lib/languages.ts";
import { clipUrlFor, wordingToSpeak } from "../src/lib/voiceClips.ts";
import { spotterLines, spotterSummary } from "../src/lib/api.ts";

test("the recorded Sarvam sentence is played wherever there is one, and the wording is read out only without it", () => {
  assert.equal(wordingToSpeak("a line", true), null);
  assert.equal(wordingToSpeak("a line", false), "a line");
  for (const code of SUPPORTED_LANGUAGE_CODES) assert.ok(clipUrlFor("squat_too_deep", code), code);
});

test("who worded the lines is read from beside the data, and an unknown author is never Sarvam", async (t) => {
  const lines = { squat_too_deep: ["Stop a little higher on this one."] };
  assert.deepEqual(cleanLines(lines, "Squat", "en-IN"), lines);
  let extra = {};
  t.mock.method(globalThis, "fetch", async () => Response.json({ mode: "live", data: { lines, summary: "Good set.", wordedBy: "sarvam" }, latencyMs: 1, ...extra }));
  const authors = async () => [(await spotterLines("Squat", "en-IN")).data.wordedBy, (await spotterSummary({ exercise: "Squat", count: 3, faults: [] }, "en-IN")).data.wordedBy];
  assert.deepEqual(await authors(), ["groq", "groq"]);
  extra = { wordedBy: "sarvam" };
  assert.deepEqual(await authors(), ["sarvam", "sarvam"]);
  extra = { wordedBy: "someone" };
  assert.deepEqual(await authors(), ["groq", "groq"]);
});
