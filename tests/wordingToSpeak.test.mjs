import assert from "node:assert/strict";
import { test } from "node:test";
import { wordingToSpeak } from "../src/lib/voiceClips.ts";

test("Groq's wording is spoken where the browser has a free voice, and the recorded sentence where it has none", () => {
  assert.equal(wordingToSpeak("groq line", true, true), "groq line"); // Hindi on Chrome for Windows
  assert.equal(wordingToSpeak("groq line", false, true), null); // Telugu on Chrome for Windows: the Bulbul clip
  assert.equal(wordingToSpeak("groq line", false, false), "groq line"); // no clip: as before, a live voice
  assert.equal(wordingToSpeak(null, true, true), null); // Groq has written nothing: the fixed sentence
});
