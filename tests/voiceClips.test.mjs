import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { INDIAN_LANGUAGES } from "../src/lib/languages.ts";
import { clipTextsFor, cueTextFor, NUMBER_WORDS } from "../src/lib/pose/cueText.ts";
import { VOICE_CLIPS } from "../src/lib/voiceClipList.ts";
import { clipUrlForText, loadClips, repClipUrlFor, sayRepNumber, stopRepNumber } from "../src/lib/voiceClips.ts";

test("a rep is counted aloud from 1 to 20 in every language, and by the chime after that", () => {
  for (const { code } of INDIAN_LANGUAGES) {
    assert.equal(new Set(NUMBER_WORDS[code]).size, 20, code);
    for (let reps = 1; reps <= 20; reps++) assert.equal(repClipUrlFor(reps, code), `/voice/${code}/n${reps}.mp3`);
    for (const reps of [0, 21, 100]) assert.equal(repClipUrlFor(reps, code), null);
  }
  assert.equal(repClipUrlFor(1, "en-IN"), null);
  assert.equal(repClipUrlFor(1, "hi-IN", {}), null);
  assert.equal(repClipUrlFor(1, "hi-IN", { "hi-IN/n1": "दो" }), null);
});

test("every fixed sentence and number has its recording", () => {
  for (const { code } of INDIAN_LANGUAGES)
    for (const [name, text] of Object.entries(clipTextsFor(code))) {
      assert.equal(VOICE_CLIPS[`${code}/${name}`], text, `${code}/${name}`);
      assert.ok(existsSync(`public/voice/${code}/${name}.mp3`), `${code}/${name}`);
    }
});

test("a fixed sentence is found by its words, and any other sentence is not", () => {
  assert.equal(clipUrlForText(cueTextFor("good_form", "ta-IN"), "ta-IN"), "/voice/ta-IN/good_form.mp3");
  assert.equal(clipUrlForText(cueTextFor("good_form", "ta-IN"), "te-IN"), null);
  assert.equal(clipUrlForText("Something else", "ta-IN"), null);
});

test("a number is said only once its recording has arrived, and a cut-off one does not chime", async () => {
  const played = [];
  let reject;
  const real = { fetch: globalThis.fetch, Audio: globalThis.Audio };
  globalThis.fetch = async () => ({ ok: true, blob: async () => new Blob(["x"]) });
  globalThis.Audio = class {
    constructor(src) { this.src = src; }
    play() { played.push(this.src); return new Promise((_, no) => (reject = no)); }
    pause() { reject(new Error("cut")); }
  };
  let chimes = 0;
  const chime = () => chimes++;
  try {
    assert.equal(sayRepNumber(3, "kn-IN", chime), false);
    loadClips("kn-IN");
    await new Promise((done) => setTimeout(done, 50));
    assert.equal(sayRepNumber(3, "kn-IN", chime), true);
    assert.match(played[0], /^blob:/);
    stopRepNumber();
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(chimes, 0);
    assert.equal(sayRepNumber(4, "kn-IN", chime), true);
    reject(new Error("blocked"));
    await new Promise((done) => setTimeout(done, 0));
    assert.equal(chimes, 1);
    assert.equal(sayRepNumber(21, "kn-IN", chime), false);
  } finally {
    Object.assign(globalThis, real);
  }
});
