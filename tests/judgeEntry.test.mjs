import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import { test } from "node:test";
import { INDIAN_LANGUAGES } from "../src/lib/languages.ts";
import { cueTextFor } from "../src/lib/pose/cueText.ts";
import { VOICE_CLIPS } from "../src/lib/voiceClipList.ts";

const sampler = readFileSync("src/components/VoiceSampler.tsx", "utf8");
const scan = readFileSync("src/components/ChartWorkspace.tsx", "utf8");

test("the landing-page voice player has a button only for supported languages", () => {
  const codes = sampler.match(/FEATURED_CODES = \[([^\]]+)\]/)[1].match(/[a-z]{2}-IN/g);
  const supported = INDIAN_LANGUAGES.map((l) => l.code);
  assert.equal(new Set(codes).size, 6);
  for (const code of codes) assert.ok(supported.includes(code), code);
  assert.match(sampler, /OTHERS = INDIAN_LANGUAGES\.filter\(\(l\) => !FEATURED_CODES\.includes\(l\.code\)\)/);
});

test("every sample on the voice player has a recording of the sentence it shows", () => {
  const cues = [...sampler.matchAll(/\{ cue: "(\w+)"/g)].map((m) => m[1]);
  assert.equal(cues.length, 2);
  for (const { code } of INDIAN_LANGUAGES)
    for (const cue of cues) {
      assert.ok(statSync(`public/voice/${code}/${cue}.mp3`).size > 0, `${code}/${cue}`);
      assert.equal(VOICE_CLIPS[`${code}/${cue}`], cueTextFor(cue, code));
    }
});

test("the sample documents exist, are PNG images and are under the 4 MB upload limit", () => {
  const paths = [...scan.matchAll(/"(\/samples\/[^"]+)"/g)].map((m) => m[1]);
  assert.equal(paths.length, 2);
  for (const path of paths) {
    const bytes = readFileSync(`public${path}`);
    assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", path);
    assert.ok(bytes.length < 4 * 1024 * 1024, path);
  }
});

test("the landing-page walkthrough video and its cover image exist and stay small", () => {
  const landing = readFileSync("src/components/LandingPage.tsx", "utf8");
  assert.match(landing, /<source src="\/walkthrough\.mp4" type="video\/mp4" \/>/);
  assert.match(landing, /poster="\/walkthrough-poster\.jpg"/);
  const video = readFileSync("public/walkthrough.mp4");
  assert.equal(video.subarray(4, 8).toString("latin1"), "ftyp");
  assert.ok(video.length < 5 * 1024 * 1024, "video under 5 MB");
  assert.ok(statSync("public/walkthrough-poster.jpg").size < 300 * 1024, "cover image under 300 KB");
});
