import { EXERCISE_NAMES } from "./wger";

// Reads a training note for sets the user did and joints that hurt, with fixed rules and no AI.
// It only suggests: nothing is saved until the user taps the button under the note.

export interface DetectedSet {
  exercise: string;
  sets: number;
  reps: number;
}

export interface NoteFindings {
  sets: DetectedSet[];
  /** Profile focus areas, spelled as the profile stores them. */
  soreJoints: string[];
}

const MAX_SETS = 10;
const MAX_REPS = 200;

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60,
};

/** Each way of writing an exercise -> the name it is logged under. Spotter's own movements first. */
const ALIASES: [written: string, name: string][] = [
  ["squat", "Squat"],
  ["bodyweight squat", "Squat"],
  ["push up", "Pushup"],
  ["pushup", "Pushup"],
  ["press up", "Pushup"],
  ["surya namaskar", "Surya Namaskar"],
  ["sun salutation", "Surya Namaskar"],
  ...EXERCISE_NAMES.filter((name) => name !== "Push-up").map((name): [string, string] => [plainWords(name), name]),
];

function plainWords(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

// Longest first, so "goblet squat" is not read as "squat".
const NAME_BY_ALIAS = new Map(ALIASES);
const EXERCISE = `(${[...NAME_BY_ALIAS.keys()].sort((a, b) => b.length - a.length).join("|")})(?:e?s)?\\b`;
const HOW = "(?:(?:good|clean|slow|full|deep|easy|hard|more) )?";
const SETS_REPS = "(\\d{1,2}) ?(?:x|by|sets?(?: of)?) ?(\\d{1,3})\\b(?: reps?)?(?: of)?";

const PATTERNS: { re: RegExp; read: (m: RegExpMatchArray) => { sets: number; reps: number; alias: string } }[] = [
  // "3 x 12 squats", "3 sets of 12 squats"
  { re: new RegExp(`\\b${SETS_REPS} ${HOW}${EXERCISE}`, "g"), read: (m) => ({ sets: +m[1], reps: +m[2], alias: m[3] }) },
  // "squats 3 x 12"
  { re: new RegExp(`\\b${EXERCISE} ${SETS_REPS}(?! ?(?:kg|kgs|lb|lbs|min|mins|sec|secs|seconds|minutes)\\b)`, "g"), read: (m) => ({ alias: m[1], sets: +m[2], reps: +m[3] }) },
  // "12 squats", "12 reps of squats"
  { re: new RegExp(`(?<!sets of )\\b(\\d{1,3})(?: reps?)?(?: of)? ${HOW}${EXERCISE}`, "g"), read: (m) => ({ sets: 1, reps: +m[1], alias: m[2] }) },
];
const [NUMBERS_FIRST, NAME_FIRST, REPS_ONLY] = PATTERNS;

/** Words that say the sets were not done, or not done today. The whole sentence is then left alone. */
const NOT_DONE = /कल|परसों|\b(yesterday|kal|parso|last (?:week|night|month|time)|days? ago|(?:mon|tues|wednes|thurs|fri|satur|sun)day|goal|target|aim|aiming|should|want|wanted|need to|have to|would|hope|hoping|skip|skipped|skipping|missed|did not|didn t|could not|couldn t|tomorrow|plan|planning|will do|going to|next time)\b/;

const SORE =
  /\b(sore|soreness|stiff|stiffness|pain|pains|painful|hurt|hurts|hurting|ache|aches|aching|ached|achy|tight|tightness|tender|twinge|strain|strained|sprain|sprained|uncomfortable|discomfort|dard|dukh|jakad)\b|दर्द|दुख|अकड़/;
const FINE =
  /\b(no|not|never|without|free|gone|fine|ok|okay|better|healed|nahi|nahin|isn t|wasn t|doesn t|didn t|don t)\b|नहीं/;

const JOINTS: [RegExp, string[]][] = [
  [/\b(?:right (?:and|aur|&) left|left (?:and|aur|&) right|both) (?:knees?|ghutn[ae])\b/, ["Right Knee", "Left Knee"]],
  [/\bright (?:knee|ghutna|ghutne)\b|दाएं घुटन|दाहिने घुटन/, ["Right Knee"]],
  [/\bleft (?:knee|ghutna|ghutne)\b|बाएं घुटन/, ["Left Knee"]],
  // "Back" alone is read as the lower back only when it is clearly the body part, not "came back".
  [/\blower back\b|\bkamar\b|\b(?:my|the) back\b(?! (?:to|in|at|home)\b)|(?<!\b(?:upper|came|come|coming|go|going|went|get|got|getting) )\bback (?:pain|ache|aches|is|was|felt|feels|hurt|hurts|sore|stiff|tight)\b|कमर/, ["Lower Back"]],
  [/\bshoulders?\b|\bkandh[ae]\b|कंध/, ["Shoulders"]],
  [/\bwrists?\b|\bkalai\b|कलाई/, ["Wrists"]],
  [/\bneck\b|\bgardan\b|गर्दन/, ["Neck"]],
];
// A knee with no side named could be either one, so both are offered and the user picks.
const ANY_KNEE = /\b(?:knees?|ghutn[ae])\b|घुटन/;

/** One clause per idea, so "right knee sore, no back pain" is not read as a sore back. */
function clauses(text: string): string[] {
  const out: string[] = [];
  for (const part of text.toLowerCase().replace(/[’']/g, " ").split(/[.!?;,\n।]+|\bbut\b|\blekin\b|\bthough\b/)) {
    // "and" joins two joints ("knee and back are sore") or two ideas ("knee is sore and back is fine").
    const halves = part.split(/\band\b|\baur\b/);
    if (halves.length > 1 && halves.every((h) => SORE.test(h) || FINE.test(h))) out.push(...halves);
    else out.push(part);
  }
  return out.map((c) => c.replace(/\s+/g, " ").trim()).filter(Boolean);
}

function soreIn(clause: string): string[] {
  if (!SORE.test(clause) || FINE.test(clause)) return [];
  const found = JOINTS.filter(([re]) => re.test(clause)).flatMap(([, names]) => names);
  if (ANY_KNEE.test(clause) && !found.includes("Right Knee") && !found.includes("Left Knee")) found.push("Right Knee", "Left Knee");
  return found;
}

/** Lower case, numbers as digits, punctuation gone. Letters of every script stay, so "20 किलो squat" is not read as 20 squats. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’']/g, " ")
    .replace(/\b(twenty|thirty|forty|fifty|sixty)[\s-]+(one|two|three|four|five|six|seven|eight|nine)\b/g, (_, tens, unit) => String(NUMBER_WORDS[tens] + NUMBER_WORDS[unit]))
    .replace(/[a-z]+/g, (word) => (Object.prototype.hasOwnProperty.call(NUMBER_WORDS, word) ? String(NUMBER_WORDS[word]) : word))
    // Hundreds in words are too many for one set, and must not be read as what follows them.
    .replace(/\bhundred(?: and)?(?: \d+)?/g, "hundred")
    .replace(/[×*]/g, " x ")
    .replace(/(\d)\s*x\s*(\d)/g, "$1 x $2")
    .replace(/(\d),(\d{3})\b/g, "$1$2");
}

/** "12-15 squats": which number was done is a guess, so nothing is offered. */
const RANGE = /\d\s*(?:[-–—]|\bto\b)\s*\d/;

function setsIn(sentence: string): DetectedSet[] {
  const whole = normalise(sentence);
  if (NOT_DONE.test(whole.replace(/\s+/g, " "))) return [];
  // "Squats 3x12, pushups 3x10" is two ideas. A comma before a number may still belong to the name before it.
  return whole.split(/,(?!\s*\d)/).flatMap(setsInPart);
}

function setsInPart(part: string): DetectedSet[] {
  if (RANGE.test(part)) return [];
  let text = ` ${part.replace(/[^a-z0-9\p{L}\p{M}]+/gu, " ").trim()} `;
  const found: { at: number; set: DetectedSet }[] = [];
  // "squats 3x12 pushups 3x10" names the exercise first; "3x12 squats 3x10 pushups" the numbers. Whichever comes first decides.
  const [nameAt, numbersAt] = [NAME_FIRST, NUMBERS_FIRST].map((p) => text.search(new RegExp(p.re.source)));
  const nameFirst = nameAt >= 0 && (numbersAt < 0 || nameAt < numbersAt);
  for (const { re, read } of nameFirst ? [NAME_FIRST, NUMBERS_FIRST, REPS_ONLY] : [NUMBERS_FIRST, NAME_FIRST, REPS_ONLY]) {
    for (const m of [...text.matchAll(re)]) {
      const { sets, reps, alias } = read(m);
      // Blank out what was read, so a looser pattern cannot read the same words again.
      text = text.slice(0, m.index) + "#".repeat(m[0].length) + text.slice(m.index + m[0].length);
      const exercise = NAME_BY_ALIAS.get(alias);
      if (!exercise || sets < 1 || sets > MAX_SETS || reps < 1 || reps > MAX_REPS) continue;
      found.push({ at: m.index, set: { exercise, sets, reps } });
    }
  }
  return found.sort((a, b) => a.at - b.at).map((f) => f.set);
}

export function parseNote(note: string): NoteFindings {
  const text = note.slice(0, 5000);
  const sets: DetectedSet[] = [];
  for (const found of text.split(/[.!?;\n।]+/).flatMap(setsIn)) {
    // "15 squats, rest, 15 squats" is two sets of the same thing, offered as one button.
    const same = sets.find((s) => s.exercise === found.exercise && s.reps === found.reps);
    if (same) same.sets = Math.min(MAX_SETS, same.sets + found.sets);
    else if (sets.length < 6) sets.push(found);
  }
  const soreJoints = [...new Set(clauses(text).flatMap(soreIn))];
  return { sets, soreJoints };
}
