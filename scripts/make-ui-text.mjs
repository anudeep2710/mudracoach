// Translates the words on the screen (src/lib/uiText.ts) with Sarvam into src/lib/uiTextList.ts.
// Only missing, changed or unfit lines are sent. Every line is one paid Sarvam call.
//
//   node --import ./tests/setup.mjs scripts/make-ui-text.mjs all                    count only, spends nothing
//   node --import ./tests/setup.mjs scripts/make-ui-text.mjs te-IN --make           translate them (or: all --make)
//   node --import ./tests/setup.mjs scripts/make-ui-text.mjs all --back             safety lines and camera errors back to English
//   ... --only save_set,form   these keys only       --out <folder>   where spent.json and back-translation.txt go

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { INDIAN_LANGUAGES } from "../src/lib/languages.ts";
import { hasText, t, UI_ENGLISH } from "../src/lib/uiText.ts";
import { askFor, textProblem, uiTextProblems } from "../src/lib/uiTextCheck.ts";
import { UI_TEXT, UI_TEXT_FROM } from "../src/lib/uiTextList.ts";

const MAX_CHARACTERS = 50_000; // all runs together, counted in spent.json
const SAMPLE = "24"; // stands for {n}: Sarvam writes a small number such as 8 out in words
const PAUSE_MS = 1_050; // Sarvam refuses more than about 60 calls a minute
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const codes = INDIAN_LANGUAGES.map((l) => l.code).filter((c) => args[0] === "all" || c === args[0]);
if (codes.length === 0) throw new Error("Name a language code such as te-IN, or all.");
const only = option("--only")?.split(",");
const out = option("--out") ?? ".ui-text";
const back = args.includes("--back");

const jobs = back
  ? codes.flatMap((code) =>
      Object.keys(UI_ENGLISH)
        .filter((key) => (only ? only.includes(key) : /^(report|camera)_/.test(key)) && hasText(key, code))
        .map((key) => ({ code, key, text: t(key, code, SAMPLE) }))
    )
  : uiTextProblems(codes, UI_TEXT, UI_TEXT_FROM)
      .filter((p) => !only || only.includes(p.key))
      .map(({ code, key, problem }) => ({ code, key, problem, ask: askFor(key, code), text: askFor(key, code).replace("{n}", SAMPLE) }));

const ledger = join(out, "spent.json");
let spent = existsSync(ledger) ? JSON.parse(readFileSync(ledger, "utf8")).characters : 0;
const planned = jobs.reduce((n, j) => n + j.text.length, 0);
console.log(`${jobs.length} lines, ${planned} characters. Spent before: ${spent}.`);
if (!args.includes("--make") && !back) {
  for (const j of jobs.filter((j) => j.problem !== "missing or changed")) console.log(j.code, j.key, j.problem, UI_TEXT[j.code][j.key]);
  process.exit(0);
}
if (spent + planned > MAX_CHARACTERS) throw new Error(`That would pass the limit of ${MAX_CHARACTERS} characters.`);

const apiKey = readFileSync(".env.local", "utf8").match(/^SARVAM_API_KEY=["']?([^"'\r\n]+)/m)?.[1];
if (!apiKey) throw new Error("SARVAM_API_KEY is missing from .env.local.");
mkdirSync(out, { recursive: true });

// The same call as src/lib/mayura.ts, in the formal style so that English words are not mixed in.
async function translate({ code, text, ask }, tries = 3) {
  const res = await fetch("https://api.sarvam.ai/translate", {
    method: "POST",
    headers: { "api-subscription-key": apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      input: text,
      source_language_code: back ? code : "en-IN",
      target_language_code: back ? "en-IN" : code,
      model: "mayura:v1",
      mode: "formal",
      enable_preprocessing: true,
      // The native script option also spells numbers out, so a line that shows a number goes without it.
      ...(back || ask.includes("{n}") ? {} : { output_script: "spoken-form-in-native" }),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 429 && tries > 0) {
    await sleep(20_000);
    return translate({ code, text, ask }, tries - 1);
  }
  if (!res.ok) throw new Error(`Sarvam refused: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  const translated = (await res.json()).translated_text?.trim();
  if (!translated) throw new Error("Sarvam returned no text.");
  return translated;
}

const list = structuredClone(UI_TEXT);
const from = structuredClone(UI_TEXT_FROM);
const pairs = [];
async function work() {
  for (const job of jobs) {
    const started = Date.now();
    let text = await translate(job);
    spent += job.text.length;
    await sleep(PAUSE_MS - (Date.now() - started));
    if (back) {
      pairs.push(`${job.key} ${job.code}\n  now: ${job.text}\n  back: ${text}`);
      continue;
    }
    if (!/[.?!]$/.test(UI_ENGLISH[job.key])) text = text.replace(/[.।]$/, ""); // a label has no full stop
    if (job.ask.includes("{n}")) text = text.replace(/\p{Nd}+/u, "{n}");
    (list[job.code] ??= {})[job.key] = text;
    (from[job.code] ??= {})[job.key] = job.ask;
    const problem = textProblem(job.key, job.code, text);
    if (problem) console.log(job.code, job.key, problem, text);
  }
}

// Written once at the end, also after a failure: what was paid for is kept.
try {
  await work();
} finally {
  writeFileSync(ledger, JSON.stringify({ characters: spent }));
  if (back) writeFileSync(join(out, "back-translation.txt"), pairs.sort().join("\n") + "\n");
  else
    writeFileSync(
      "src/lib/uiTextList.ts",
      `// Written by scripts/make-ui-text.mjs with Sarvam Translate. Do not edit: change src/lib/uiText.ts and run it again.\n` +
        `export const UI_TEXT: Record<string, Record<string, string>> = ${JSON.stringify(list, null, 2)};\n\n` +
        `/** The English each line was made from, so a changed line is found. Not used by the app. */\n` +
        `export const UI_TEXT_FROM: Record<string, Record<string, string>> = ${JSON.stringify(from, null, 2)};\n`
    );
}
console.log(`Spent in total: ${spent} characters.`);
