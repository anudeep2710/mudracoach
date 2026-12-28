import assert from "node:assert/strict";
import { test } from "node:test";
import { voiceForLanguage } from "../src/lib/browserVoice.ts";

const v = (...langs) => langs.map((lang) => ({ lang }));

test("a voice is used only for its own language", () => {
  assert.equal(voiceForLanguage(v("en-US", "en-GB"), "hi-IN"), null);
  assert.equal(voiceForLanguage([], "ta-IN"), null);
  assert.equal(voiceForLanguage(v("en-US", "hi_IN"), "hi-IN").lang, "hi_IN");
  assert.equal(voiceForLanguage(v("ta-LK", "ta-IN"), "ta-IN").lang, "ta-IN");
  assert.equal(voiceForLanguage(v("en-US", "ta"), "ta-IN").lang, "ta");
  assert.equal(voiceForLanguage(v("en-US"), "en-IN").lang, "en-US");
  assert.equal(voiceForLanguage(v("hi-IN", "en-US", "en_IN"), "en-IN").lang, "en_IN");
  assert.equal(voiceForLanguage(v("hi-IN"), "en-IN"), null);
  assert.equal(voiceForLanguage(v("or-IN"), "od-IN").lang, "or-IN");
});
