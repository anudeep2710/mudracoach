// The coach's words: what the writer (Sarvam 105B, or Groq as backup) is asked for, and what may be spoken from its
// answers. Pure functions.
//
// The on-device rules (lib/pose/rules.ts) decide what is wrong. Before a set the writer gives a few ways to say
// each warning; after it, it sums the set up. Whatever fails a check is dropped, and the fixed sentences
// (lib/pose/cueText.ts) are used instead.

import { isEnglish } from "@/lib/languages";
import type { CueKey, ExerciseName } from "@/lib/pose/rules";
import { isExerciseName } from "@/lib/pose/rules";
import type { PoseTelemetry } from "@/lib/pose/telemetry";

interface Fault {
  /** The fault and its fix in plain words. Never says that a joint is flagged as injured. */
  problem: string;
  fix: string;
  exercises: readonly ExerciseName[];
  /** Words that would tell the user to do the opposite. */
  wrongWay?: RegExp;
  /** What a warning must still say once its translation is read back in English. */
  means: RegExp;
}

const UP = /\b(up|upwards?|rise|raise|higher|lift|less|stand)\b/i;
const STRAIGHT = /\b(straight\w*|upright|tall|erect|lift|raise|up)\b/i;

const SQUAT_DEPTH: Fault = {
  problem: "the squat is too deep",
  fix: "rise up a little and bend the knees less",
  exercises: ["Squat"],
  means: UP,
  wrongWay: /\b(deeper|lower|sink|drop)\b/i,
};

const FAULTS: Partial<Record<CueKey, Fault>> = {
  squat_too_deep: SQUAT_DEPTH,
  // Fires only for a flagged knee. It is described as a plain depth fault, so the injury is not passed on.
  squat_knee_protect: SQUAT_DEPTH,
  squat_back_rounding: {
    problem: "the torso leans too far forward",
    fix: "lift the chest and keep the back straighter",
    exercises: ["Squat"],
    means: STRAIGHT,
    wrongWay: /\b(lean|bend|fold) (further |more )?forward|\bround your\b/i,
  },
  pushup_hips_sagging: {
    problem: "the hips are sagging",
    fix: "lift the hips into a straight line",
    exercises: ["Pushup"],
    means: UP,
    wrongWay: /\b(lower|drop|sink)\b/i,
  },
  pushup_hips_piking: {
    problem: "the hips are too high",
    fix: "bring the hips down into a straight line",
    exercises: ["Pushup"],
    means: /\b(down|lower|drop|straight\w*)\b/i,
    wrongWay: /\b(lift|raise|higher)\b/i,
  },
  pushup_shoulder_depth: {
    problem: "the pushup goes too low",
    fix: "push up sooner and keep the chest further from the floor",
    exercises: ["Pushup"],
    means: UP,
    wrongWay: /\b(deeper|lower|sink|drop)\b/i,
  },
  surya_plank_sagging: {
    problem: "the hips are dropping in the plank",
    fix: "tighten the core and lift the hips into line",
    exercises: ["Surya Namaskar"],
    means: /\b(up|lift|raise|tight\w*|firm|straight\w*)\b/i,
    wrongWay: /\b(lower|drop|sink)\b/i,
  },
  surya_fold_bend_knees: {
    problem: "the knees are locked in the forward fold",
    fix: "soften the knees a little",
    exercises: ["Surya Namaskar"],
    means: /\b(bend|soft\w*|loose\w*|relax|fold)\b/i,
    wrongWay: /\b(less|reduce|straight\w*|lock|don't|not|without)\b/i,
  },
  surya_knee_too_deep: {
    problem: "the knee bends too deep",
    fix: "rise up a little and bend the knee less",
    exercises: ["Surya Namaskar"],
    means: UP,
    wrongWay: /\b(deeper|lower|sink|drop)\b|\b(raise|lift) (your|the) knee/i,
  },
  desk_neck_forward: {
    problem: "the head is too far forward",
    fix: "move the head back, in line with the body",
    exercises: ["Desk Posture"],
    means: /\b(back|backwards?|behind)\b/i,
    wrongWay: /\b(push|move|bring|lean)\b[^,.]*\bforward\b|\b(turn|rotate|twist)\w*\b/i,
  },
  desk_slouching: {
    problem: "the back is slouching",
    fix: "sit tall and straighten the back",
    exercises: ["Desk Posture"],
    means: STRAIGHT,
    wrongWay: /\b(lean|bend) (further |more )?forward|\bround your\b/i,
  },
  desk_shoulders_uneven: {
    problem: "one shoulder is higher than the other",
    fix: "relax and level the shoulders",
    exercises: ["Desk Posture"],
    means: /\b(level|equal\w*|even\w*|same|balance\w*|relax|straight\w*)\b/i,
  },
  pushup_hands_position: {
    problem: "the hands are too far from the shoulders",
    fix: "place the hands right under the shoulders",
    exercises: ["Pushup"],
    means: /\b(under|below|beneath)\b/i,
  },
  surya_arms_bent: {
    problem: "the raised arms are bent",
    fix: "stretch both arms straight up",
    exercises: ["Surya Namaskar"],
    wrongWay: /\b(lower|down|bend)\b/i,
    means: /\b(up|upwards?|straight\w*|stretch\w*|extend\w*)\b/i,
  },
  head_out_of_line: {
    problem: "the head is not in line with the back",
    fix: "keep the head in one straight line with the back",
    exercises: ["Squat", "Pushup", "Surya Namaskar"],
    wrongWay: /\b(turn|rotate|twist)\w*\b/i,
    means: /\b(line|straight\w*|align\w*|level)\b/i,
  },
  desk_hand_raised: {
    problem: "a hand is raised",
    fix: "lower the hand and rest it on the desk",
    exercises: ["Desk Posture"],
    wrongWay: /\b(raise|lift|up)\b/i,
    means: /\b(down|lower|rest|drop)\b/i,
  },
  desk_looking_up: {
    problem: "the chin points up",
    fix: "lower the chin a little and look straight ahead",
    exercises: ["Desk Posture"],
    wrongWay: /\b(raise|lift|look up)\b/i,
    means: /\b(down|lower|drop|tuck)\b/i,
  },
  desk_looking_down: {
    problem: "the face points down",
    fix: "lift the head and look straight ahead",
    exercises: ["Desk Posture"],
    wrongWay: /\b(lower|look down)\b/i,
    means: /\b(up|raise|lift)\b/i,
  },
  desk_head_turned: {
    problem: "the face is turned to one side",
    fix: "turn the face to the front",
    exercises: ["Desk Posture"],
    means: /\b(front|forward|ahead|straight)\b/i,
  },
  desk_head_tilted: {
    problem: "the head is tilted to one side",
    fix: "hold the head straight",
    exercises: ["Desk Posture"],
    means: /\b(straight\w*|upright|level)\b/i,
  },
  desk_leaning_side: {
    problem: "the body leans to one side",
    fix: "sit up straight without leaning",
    exercises: ["Desk Posture"],
    means: /\b(straight\w*|upright|tall)\b/i,
  },
};

/** Different ways to say each warning, by cue. */
export type Lines = Partial<Record<CueKey, string[]>>;
export const WAYS_PER_CUE = 2;

/** A flagged knee is worded as a plain depth fault, so its warnings are shared and the injury is never sent. */
export const sharedCue = (cueKey: CueKey): CueKey => (cueKey === "squat_knee_protect" ? "squat_too_deep" : cueKey);

/** The warnings written for an exercise: all of them, whoever asks, so the request says nothing about the user. */
export function cuesFor(exercise: ExerciseName): CueKey[] {
  return (Object.keys(FAULTS) as CueKey[]).filter((key) => sharedCue(key) === key && FAULTS[key]?.exercises.includes(exercise));
}

type Measure = "kneeAngle" | "backAngle" | "elbowAngle" | "shoulderSymmetry" | "primaryMetricValue" | "secondaryMetricValue";
/** The measured number that shows how far off a mistake was, and what it means. */
const MEASURES: Partial<Record<CueKey, [Measure, string]>> = {
  squat_too_deep: ["kneeAngle", "knee angle, where 180 is straight"],
  squat_back_rounding: ["backAngle", "torso angle, where 90 is upright"],
  pushup_hips_sagging: ["secondaryMetricValue", "body line angle, where 180 is straight"],
  pushup_hips_piking: ["secondaryMetricValue", "body line angle, where 180 is straight"],
  pushup_shoulder_depth: ["elbowAngle", "elbow angle, where 180 is straight"],
  surya_knee_too_deep: ["kneeAngle", "knee angle, where 180 is straight"],
  surya_arms_bent: ["elbowAngle", "elbow angle, where 180 is straight"],
  desk_neck_forward: ["primaryMetricValue", "forward neck tilt, where 0 is upright"],
  desk_slouching: ["secondaryMetricValue", "torso lean, where 0 is upright"],
  desk_shoulders_uneven: ["shoulderSymmetry", "shoulder level in percent, where 100 is level"],
  desk_head_tilted: ["primaryMetricValue", "head tilt, where 0 is upright"],
  desk_leaning_side: ["secondaryMetricValue", "side lean, where 0 is upright"],
};

/** How far off a mistake is in this reading, or null when no number shows it. */
export function faultValue(cueKey: CueKey, pose: PoseTelemetry): number | null {
  const measure = MEASURES[cueKey];
  return measure ? pose[measure[0]] : null;
}
/** Degrees away from upright are worse when larger; joint angles and shoulder level when smaller. */
export const isWorse = (cueKey: CueKey, value: number, than: number) => (MEASURES[cueKey]?.[1].includes("where 0") ? value > than : value < than);

const STYLE = "Use plain everyday words that translate easily: no idioms, no gym slang, no names, no medical words.";

export function linesPrompt(exercise: ExerciseName, keys: readonly CueKey[] = cuesFor(exercise)): string {
  return [
    `You are a friendly spotter for this exercise: ${exercise}.${exercise === "Desk Posture" ? " The person is sitting at a desk." : ""}`,
    `For each problem below, write ${WAYS_PER_CUE} different warnings to say aloud the moment it happens.`,
    "Each one is a complete, natural English sentence of 5 to 10 words that tells the person to do that fix and nothing else.",
    `${STYLE} No numbers. Say what to do, not what to avoid.`,
    `Answer all ${keys.length} problems, each with its name and its list of sentences.`,
    ...keys.map((key) => `${key}: ${FAULTS[key]?.problem}. Fix: ${FAULTS[key]?.fix}.`),
  ].join("\n");
}

/** A list, not one field per problem: Groq sometimes stops early, and with required fields the whole answer is refused. */
export function linesSchema(keys: readonly CueKey[]) {
  const item = {
    type: "object",
    properties: { problem: { type: "string", enum: keys }, sentences: { type: "array", items: { type: "string" } } },
    required: ["problem", "sentences"],
    additionalProperties: false,
  };
  return { type: "object", properties: { warnings: { type: "array", items: item } }, required: ["warnings"], additionalProperties: false };
}

export const LIST_SCHEMA = {
  type: "object",
  properties: { lines: { type: "array", items: { type: "string" } } },
  required: ["lines"],
  additionalProperties: false,
};

function parse(content: unknown): Record<string, unknown> | null {
  if (typeof content !== "string") return null;
  try {
    const value: unknown = JSON.parse(content.replace(/```(json)?/gi, "").trim());
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const tidy = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/[\u2010-\u2014]/g, "-").replace(/\s+/g, " ").trim();
const FORBIDDEN = /\b(degrees?|pain|injur\w*|doctor|physio\w*|medical)\b/i;

/** One plain English sentence that does not say the opposite of the fix, or null. */
export function readWarning(value: unknown, cueKey: CueKey): string | null {
  if (typeof value !== "string") return null;
  const text = tidy(value);
  if (text.length < 8 || text.length > 100 || !/^[A-Za-z][A-Za-z ,;'-]*[.!]?$/.test(text)) return null;
  if (FORBIDDEN.test(text) || !keepsMeaning(text, cueKey)) return null;
  return text;
}

/** The writer's warnings that may be used, as [cue, sentence] pairs ready to be translated in one go. */
export function readLines(content: unknown, exercise: ExerciseName): [CueKey, string][] {
  const warnings = parse(content)?.warnings;
  if (!Array.isArray(warnings)) return [];
  const answer = Object.fromEntries((warnings as unknown[]).map((w) => [String((w as { problem?: unknown } | null)?.problem), (w as { sentences?: unknown } | null)?.sentences]));
  return cuesFor(exercise).flatMap((key) => {
    const list = Array.isArray(answer[key]) ? (answer[key] as unknown[]) : [];
    const good = [...new Set(list.map((text) => readWarning(text, key)).filter((text): text is string => text !== null))];
    return good.slice(0, WAYS_PER_CUE).map((text): [CueKey, string] => [key, text]);
  });
}

/** A list of exactly `count` strings, or null: with one missing, every later line would belong to another cue. */
export function readList(content: unknown, count: number): string[] | null {
  const lines = parse(content)?.lines;
  return Array.isArray(lines) && lines.length === count && lines.every((l) => typeof l === "string") ? (lines as string[]).map((l) => l.trim()) : null;
}

export function translatePrompt(languageName: string): string {
  return [
    `You translate a fitness coach's spoken instructions into simple everyday ${languageName}, the way a native speaker would say them aloud.`,
    `Polite form. Write in ${languageName} script only, with no English letters. Keep any number exactly as it is, in the digits 0-9.`,
    "Keep exactly the same instruction and the same body part. Add nothing.",
    "Return JSON with `lines`: one translation for each input line, in the same order.",
  ].join("\n");
}

export function readBackPrompt(languageName: string, lines: readonly string[]): string {
  return [
    `Each item is a ${languageName} sentence said to someone exercising. Translate each one literally into plain English.`,
    "Do not guess what was meant and do not correct mistakes. Return JSON with `lines`, in the same order.",
    JSON.stringify(lines),
  ].join("\n");
}

/** True when a sentence can be read aloud by a voice of an Indian language: no English letters left in it. */
export function isSpeakable(translated: string, maxChars = 240): boolean {
  return translated.length > 0 && translated.length <= maxChars && !/[A-Za-z]/.test(translated);
}

/**
 * True when an English sentence gives the instruction this cue is about, and not the opposite. A translation can
 * be fluent and wrong: "bring your head back" once came out as "turn your head onto your shoulders".
 */
export function keepsMeaning(english: string, cueKey: CueKey): boolean {
  const fault = FAULTS[cueKey];
  if (!fault || !fault.means.test(english) || fault.wrongWay?.test(english)) return false;
  // Someone at a desk is sitting: "stand up straight" came back once for a slouch.
  return !(fault.exercises.includes("Desk Posture") && /\bstand/i.test(english));
}

/** The translations that still mean the same, grouped by cue. */
export function checkedLines(english: readonly [CueKey, string][], native: readonly string[], back: readonly string[]): Lines {
  const out: Lines = {};
  english.forEach(([key], i) => {
    if (!isSpeakable(native[i], 120) || /\d/.test(native[i]) || !keepsMeaning(back[i], key)) return;
    const list = (out[key] ??= []);
    if (!list.includes(native[i])) list.push(native[i]);
  });
  return out;
}

/** The writer's own sentences by cue, for a user who chose English: there is nothing to translate or read back. */
export function linesInEnglish(english: readonly [CueKey, string][]): Lines {
  const out: Lines = {};
  for (const [key, text] of english) (out[key] ??= []).push(text);
  return out;
}

/** Reads warnings from the server or from this device's storage. Anything unexpected is left out. */
export function cleanLines(value: unknown, exercise: ExerciseName, languageCode: string): Lines {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const out: Lines = {};
  for (const key of cuesFor(exercise)) {
    // English has no script of its own to look for, so it is checked as the writer's answer was.
    const fits = (t: unknown): t is string => (isEnglish(languageCode) ? readWarning(t, key) === t : typeof t === "string" && isSpeakable(t, 120));
    const list = Array.isArray(raw[key]) ? (raw[key] as unknown[]).filter(fits) : [];
    if (list.length > 0) out[key] = list.slice(0, WAYS_PER_CUE);
  }
  return out;
}

// ---------------------------------------------------------------------------
// The summary after a set
// ---------------------------------------------------------------------------

export interface SetFault {
  cueKey: CueKey;
  /** Reps it was seen in. At a desk: seconds. */
  count: number;
  /** The measured number at its worst, or null when none shows it. */
  worst: number | null;
}

export interface SetSummaryInput {
  exercise: ExerciseName;
  /** Reps in the set. At a desk: seconds watched. */
  count: number;
  /** The most frequent mistakes first. Empty for a clean set. */
  faults: SetFault[];
}

/** Only the main mistake: with more, the spoken summary took over ten seconds. */
export const SUMMARY_FAULTS = 1;
const whole = (value: unknown, max: number) => (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= max ? Math.round(value) : null);

/** Checks a request from the browser. Only listed values and numbers pass, so no free text can reach the writer. */
export function parseSummaryInput(body: Record<string, unknown>): SetSummaryInput | null {
  const { exercise } = body;
  const count = whole(body.count, 36_000);
  if (!isExerciseName(exercise) || !count || !Array.isArray(body.faults)) return null;
  const allowed = cuesFor(exercise);
  const faults: SetFault[] = [];
  for (const raw of body.faults.slice(0, SUMMARY_FAULTS) as unknown[]) {
    const fault = (raw ?? {}) as Record<string, unknown>;
    const times = whole(fault.count, count);
    if (typeof fault.cueKey !== "string" || !allowed.includes(fault.cueKey as CueKey) || !times) return null;
    faults.push({ cueKey: fault.cueKey as CueKey, count: times, worst: whole(fault.worst, 180) });
  }
  return { exercise, count, faults };
}

const UNIT: Record<ExerciseName, string> = { Squat: "squats", Pushup: "pushups", "Surya Namaskar": "rounds", "Desk Posture": "seconds" };

export function summaryPrompt(input: SetSummaryInput): string {
  const unit = UNIT[input.exercise];
  const degree = (f: SetFault) => (f.worst !== null && MEASURES[f.cueKey] ? ` At its worst: ${f.worst} (${MEASURES[f.cueKey]?.[1]}).` : "");
  const facts = input.faults.map((f) => `- ${unit === "seconds" ? "For" : "In"} ${f.count} of ${input.count} ${unit}, ${FAULTS[f.cueKey]?.problem}. Fix: ${FAULTS[f.cueKey]?.fix}.${degree(f)}`);
  return [
    `You are a friendly coach. Someone just finished ${input.exercise}: ${input.count} ${unit}.`,
    ...(facts.length > 0 ? ["What the camera measured:", ...facts] : ["The camera saw no mistakes."]),
    facts.length > 0
      ? `Write three short sentences to say aloud: first that they ${unit === "seconds" ? "sat for" : "did"} ${input.count} ${unit}, then the mistake with its own count, then what to do next time. Never put two numbers in one sentence. Use the worst reading only to judge whether it was slight or strong, and never say it.`
      : "Write two short sentences to say aloud: first praise with the count, then ask them to keep the same form.",
    `${STYLE} Use only the facts and numbers above, and write numbers as digits, never as words. At most 35 words.`,
  ].join("\n");
}

export const SUMMARY_SCHEMA = { type: "object", properties: { summary: { type: "string" } }, required: ["summary"], additionalProperties: false };

const numbersIn = (text: string) => (text.match(/\d+/g) ?? []).map(Number);
/** Groq sometimes spells a count out. As a digit it can be checked like the others. */
const SPELLED = ["two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const asDigits = (text: string) => text.replace(new RegExp(`\\b(${SPELLED.join("|")})\\b`, "gi"), (word) => String(SPELLED.indexOf(word.toLowerCase()) + 2));
const NUMBER_WORDS = /\b(half|twice|most|every|all|none)\b/i;

/** The summary inside the writer's answer, or null when it holds a number that was not measured or says the opposite. */
export function readSummary(content: unknown, input: SetSummaryInput): string | null {
  const raw = parse(content)?.summary;
  if (typeof raw !== "string") return null;
  const text = asDigits(tidy(raw));
  if (text.length < 20 || text.length > 280 || !/^[A-Za-z0-9 ,;:.!'-]+$/.test(text)) return null;
  if (FORBIDDEN.test(text) || NUMBER_WORDS.test(text)) return null;
  const main = input.faults[0];
  if (main && !(numbersIn(text).includes(main.count) && FAULTS[main.cueKey]?.means.test(text))) return null;
  if (input.exercise === "Desk Posture" && /\d+ times\b/i.test(text)) return null; // seconds, not times
  // "4 of 24" turned into "24 of 4" in Hindi, where the order is the other way round.
  if (text.split(/[.!]/).some((sentence) => numbersIn(sentence).length > 1)) return null;
  const known = new Set([input.count, ...input.faults.map((f) => f.count)]);
  return numbersIn(text).every((n) => known.has(n)) ? text : null;
}

/** True when the translation holds the same numbers in the same order and can be read aloud. */
export function sameSummary(english: string, native: string): boolean {
  return isSpeakable(native, 420) && numbersIn(english).join() === numbersIn(native).join();
}
