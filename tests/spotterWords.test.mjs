import assert from "node:assert/strict";
import { test } from "node:test";
import { cuesFor } from "../src/lib/coachLines.ts";
import { savedWarnings, writeSummary, writeWarnings } from "../src/app/api/spotter/words.ts";

// Finished sentences are kept for the whole run, so each test uses an exercise of its own.
const GOOD = {
  squat_too_deep: "Rise up a little and bend less.", squat_back_rounding: "Lift your chest and keep your back straight.", head_out_of_line: "Keep your head in line with your back.",
  pushup_hips_sagging: "Lift your hips into a straight line.", pushup_hips_piking: "Bring your hips down into a straight line.", pushup_shoulder_depth: "Push up sooner from the floor.", pushup_hands_position: "Place your hands right under your shoulders.",
  surya_plank_sagging: "Tighten your core and lift your hips.", surya_fold_bend_knees: "Soften your knees a little now.", surya_knee_too_deep: "Rise up a little and bend less.", surya_arms_bent: "Stretch both arms straight up.",
};
const json = (value) => ({ ok: true, content: JSON.stringify(value) });
const warnings = (exercise, text = (key) => GOOD[key]) => json({ warnings: cuesFor(exercise).map((key) => ({ problem: key, sentences: [text(key)] })) });
const DOWN = { ok: false, reason: "Sarvam 105B timed out." };
const NO_GROQ = { ok: false, reason: "Groq is not connected." };

/** Services that note who was asked for what. */
function services({ sarvam, groq = () => NO_GROQ, translate = (lines) => ({ ok: true, lines: lines.map((_, i) => "क".repeat(i + 1)) }) }) {
  const asked = [];
  return {
    asked,
    sarvam: async (_prompt, name) => (asked.push(`sarvam ${name}`), sarvam(name)),
    groq: async (_prompt, name) => (asked.push(`groq ${name}`), groq(name)),
    translate: async (lines) => (asked.push("translate"), translate(lines)),
  };
}

test("Sarvam writes first, Groq is not asked, and saved sentences keep their author", async () => {
  const s = services({ sarvam: () => warnings("Squat"), groq: () => assert.fail("Groq was asked") });
  const out = await writeWarnings(s, "Squat", "en-IN");
  assert.equal(out.wordedBy, "sarvam");
  assert.deepEqual(out.lines.squat_too_deep, [GOOD.squat_too_deep]);
  assert.deepEqual(s.asked, ["sarvam warnings"]);
  assert.deepEqual(savedWarnings("Squat", "en-IN"), { lines: out.lines, wordedBy: "sarvam" });
  assert.equal(savedWarnings("Squat", "hi-IN"), null);

  // Another language reuses the English, and a translation that turned the instruction round is dropped.
  const back = cuesFor("Squat").map((key) => (key === "squat_too_deep" ? "Sit lower and bend more." : GOOD[key]));
  const hindi = services({ sarvam: (name) => (name === "read_back" ? json({ lines: back }) : assert.fail(name)) });
  const native = await writeWarnings(hindi, "Squat", "hi-IN");
  assert.deepEqual(hindi.asked, ["translate", "sarvam read_back"]);
  assert.equal(native.wordedBy, "sarvam");
  assert.equal(native.lines.squat_too_deep, undefined);
  assert.equal(Object.keys(native.lines).length, back.length - 1);
});

test("Groq writes when Sarvam fails, is named as the author, and is not kept for long", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const s = services({ sarvam: () => DOWN, groq: () => warnings("Pushup") });
  assert.equal((await writeWarnings(s, "Pushup", "en-IN")).wordedBy, "groq");
  assert.equal(s.asked.at(-1), "groq warnings");
  assert.equal(savedWarnings("Pushup", "en-IN").wordedBy, "groq");

  // The English is Groq's, so the translation of it is too, whoever reads it back.
  const back = cuesFor("Pushup").map((key) => GOOD[key]);
  const hindi = services({ sarvam: () => DOWN, groq: (name) => (name === "read_back" ? json({ lines: back }) : assert.fail(name)) });
  assert.equal((await writeWarnings(hindi, "Pushup", "hi-IN")).wordedBy, "groq");
  assert.deepEqual(hindi.asked, ["translate", "sarvam read_back", "groq read_back"]);

  t.mock.timers.tick(11 * 60 * 1000);
  assert.equal(savedWarnings("Pushup", "en-IN"), null);
  assert.equal((await writeWarnings(services({ sarvam: () => warnings("Pushup") }), "Pushup", "en-IN")).wordedBy, "sarvam");
});

test("Sarvam's sentences pass the same checks, and the two authors are never mixed", async () => {
  // All of them bad: a number, or the opposite of the fix.
  const bad = services({ sarvam: () => warnings("Surya Namaskar", (key) => (key === "surya_arms_bent" ? "Lower your arms and bend them." : "Lift up by 20 degrees now.")) });
  assert.deepEqual(await writeWarnings(bad, "Surya Namaskar", "en-IN"), { ok: false, reason: "The sentences did not pass the checks." });
  assert.deepEqual(bad.asked, ["sarvam warnings", "sarvam warnings", "groq warnings", "groq warnings"]);
  assert.equal(savedWarnings("Surya Namaskar", "en-IN"), null);

  // One bad sentence: it is asked for again, then left out. Groq does not fill the gap.
  const partly = services({ sarvam: () => warnings("Surya Namaskar", (key) => (key === "surya_arms_bent" ? "Lower your arms and bend them." : GOOD[key])), groq: () => assert.fail("Groq was asked") });
  const out = await writeWarnings(partly, "Surya Namaskar", "en-IN");
  assert.equal(out.wordedBy, "sarvam");
  assert.equal(out.lines.surya_arms_bent, undefined);
  assert.equal(partly.asked.length, 2);
});

test("the summary: Sarvam first, Groq when Sarvam fails or miscounts, nothing when both fail", async () => {
  const set = { exercise: "Squat", count: 12, faults: [{ cueKey: "squat_too_deep", count: 4, worst: 62 }] };
  const good = json({ summary: "You did 12 squats. In 4 of them you went too deep. Next time rise up a little." });
  const wrong = json({ summary: "You did 12 squats. In 9 of them you went too deep. Next time rise up a little." });

  const first = services({ sarvam: () => good });
  assert.equal((await writeSummary(first, set, "en-IN")).wordedBy, "sarvam");
  assert.deepEqual(first.asked, ["sarvam summary"]);
  assert.equal((await writeSummary(services({ sarvam: () => DOWN, groq: () => good }), set, "en-IN")).wordedBy, "groq");
  assert.equal((await writeSummary(services({ sarvam: () => wrong, groq: () => good }), set, "en-IN")).wordedBy, "groq");
  assert.deepEqual(await writeSummary(services({ sarvam: () => DOWN }), set, "en-IN"), DOWN);

  const native = (text) => services({ sarvam: () => good, translate: () => ({ ok: true, lines: [text] }) });
  assert.equal((await writeSummary(native("आपने 12 किए। 4 में नीचे गए।"), set, "hi-IN")).wordedBy, "sarvam");
  assert.equal((await writeSummary(native("आपने 12 किए। 5 में नीचे गए।"), set, "hi-IN")).ok, false);
});
