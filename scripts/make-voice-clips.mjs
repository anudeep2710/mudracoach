// Records the fixed warning sentences with Sarvam Bulbul, so they play at once and cost nothing in use.
// Every clip is one paid Sarvam call. It only makes clips that are missing or whose sentence has changed.
//
//   node --import ./tests/setup.mjs scripts/make-voice-clips.mjs te-IN          count only, spends nothing
//   node --import ./tests/setup.mjs scripts/make-voice-clips.mjs te-IN --make   record them (or: all --make)

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { INDIAN_LANGUAGES } from "../src/lib/languages.ts";
import { CUE_TEXT } from "../src/lib/pose/cueText.ts";
import { VOICE_CLIPS } from "../src/lib/voiceClipList.ts";

const LIST = "src/lib/voiceClipList.ts";
const [which, flag] = process.argv.slice(2);
const languages = INDIAN_LANGUAGES.filter((l) => which === "all" || l.code === which);
if (languages.length === 0) throw new Error("Name a language code such as te-IN, or all.");

const made = { ...VOICE_CLIPS };
const HEAD = "// Written by scripts/make-voice-clips.mjs: each recorded clip in public/voice and the sentence it says.\nexport const VOICE_CLIPS: Record<string, string> = ";
const todo = languages.flatMap((lang) =>
  Object.entries(CUE_TEXT[lang.code])
    .map(([key, text]) => ({ lang, name: `${lang.code}/${key}`, text }))
    .filter((c) => made[c.name] !== c.text || !existsSync(`public/voice/${c.name}.wav`))
);
console.log(`${todo.length} clips to make, ${todo.reduce((n, c) => n + c.text.length, 0)} characters.`);
if (flag !== "--make") process.exit(0);

const apiKey = readFileSync(".env.local", "utf8").match(/^SARVAM_API_KEY=["']?([^"'\r\n]+)/m)?.[1];
if (!apiKey) throw new Error("SARVAM_API_KEY is missing from .env.local.");

async function record({ lang, text }) {
  for (const [model, speaker] of [["bulbul:v4-flash", lang.speakerV4], ["bulbul:v3", lang.speakerV3]]) {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ text, target_language_code: lang.code, model, speaker }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) {
      const audio = (await res.json()).audios?.[0];
      if (audio) return Buffer.from(audio, "base64");
    }
    if ([401, 402, 403, 429].includes(res.status)) throw new Error(`Sarvam refused: HTTP ${res.status}. Stopped; run again later.`);
  }
  throw new Error("No audio returned.");
}

for (const clip of todo) {
  const audio = await record(clip);
  mkdirSync(`public/voice/${clip.lang.code}`, { recursive: true });
  writeFileSync(`public/voice/${clip.name}.wav`, audio);
  made[clip.name] = clip.text;
  writeFileSync(LIST, `${HEAD}${JSON.stringify(made, null, 2)};\n`);
  console.log(clip.name, audio.length);
}
