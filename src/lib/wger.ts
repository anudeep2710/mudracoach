// How to do an exercise, and which muscles it works, from the wger exercise database (open data, no key).
//
// What this is for: when a suggestion names one of the exercises listed here, the report shows a
// "How to do it" fold-out with wger's steps and its muscle pictures.
//
// How an exercise is found: by its exact name on the list below. Each name is pinned to one wger entry,
// read by hand, and the entry's own name is stored with it: if wger ever answers that id with a different
// exercise, nothing is shown. Entries that only define an exercise without saying how to do it (chin-up,
// dips, cycling, jumping jacks and others), or that are too long to show whole (cat-cow), were left off the list. No match, no fold-out; nothing is guessed from the
// wording of a suggestion.
//
// Limits: the steps are in English only, written by wger's volunteers, under the licence wger gives for
// each entry (shown on screen with the author). Privacy: only the wger id of the exercise is sent.

import { safeExternalFetch } from "./egress";
import { createSingleFlight } from "./singleFlight";

export interface ExerciseMuscle {
  /** Everyday name where wger has one ("Quads"), otherwise the anatomical name. */
  name: string;
  front: boolean;
  /** An overlay picture on https://wger.de/static/images/muscles/, drawn over the body outline. */
  image: string;
}

export interface ExerciseGuide {
  /** The name on our list, as the suggestion gives it. */
  name: string;
  /** wger's own English name for the entry. */
  title: string;
  /** Text that comes before the steps, such as the starting position. Often empty. */
  intro: string;
  steps: string[];
  main: ExerciseMuscle[];
  also: ExerciseMuscle[];
  /** For example "CC-BY-SA 4". */
  licence: string;
  /** The licence's page on creativecommons.org, when the entry gives one. */
  licenceUrl: string | null;
  /** The author wger credits. Left out when wger gives an email address or a link instead of a name. */
  author: string | null;
  /** The entry's page on wger.de. */
  url: string;
}

/** [name used in suggestions, wger id, wger's English name for that id]. Checked against wger on 2026-12-26. */
const EXERCISES: [name: string, id: number, wgerName: string][] = [
  // Legs
  ["Slow bodyweight squat", 1963, "Slow Squat"],
  ["Barbell squat", 615, "Squats"],
  ["Goblet squat", 203, "Dumbbell Goblet Squat"],
  ["Wall sit", 718, "Wall Squat"],
  ["Lunge", 984, "Lunges"],
  ["Reverse lunge", 999, "Reverse lunges"],
  ["Step-up", 981, "Step-ups"],
  ["Glute bridge", 265, "Glute Bridge"],
  ["Single-leg calf raise", 1203, "Calf raises, left leg"],
  // Push and pull
  ["Push-up", 1551, "Push-Up"],
  ["Knee push-up", 1218, "knee push-ups"],
  ["Chair dip", 1774, "Chair dips"],
  ["Bench press", 73, "Bench Press"],
  ["Inverted row", 1219, "Australian pull-ups"],
  ["Dumbbell shoulder press", 567, "Shoulder Press, Dumbbells"],
  ["Lateral raise", 348, "Lateral Raises"],
  ["Dumbbell bent-over row", 2762, "Bent Over Row"],
  ["Dumbbell biceps curl", 92, "Biceps Curls With Dumbbell"],
  ["Triceps kickback", 655, "Tricep Dumbbell Kickback"],
  // Core and back
  ["Plank", 458, "Plank"],
  ["Side plank", 1019, "Side plank right"],
  ["Crunch", 167, "Crunches"],
  ["Bicycle crunch", 1412, "bicycle crunches"],
  ["Lying leg raise", 377, "Leg Raises, Lying"],
  ["Russian twist", 1193, "Russian Twist"],
  ["Bird dog", 1572, "Bird Dog"],
  ["Superman", 636, "Superman"],
  // Whole body and cardio
  ["Mountain climber", 996, "Mountain climbers"],
  ["Burpee", 997, "4-count burpees"],
  ["Step jack", 1962, "Step Jack"],
  ["Marching high knees", 1965, "Marching High Knees"],
  ["Jump rope", 993, "Jump rope: basic jumps"],
  ["Kettlebell swing", 9, "2 Handed Kettlebell Swing"],
  ["Kettlebell deadlift", 1003, "Kettlebell deadlifts"],
  // Mobility
  ["Cobra stretch", 1450, "Cobra Stretch"],
  ["Child's pose", 1002, "Child's pose"],
];

/** The names a suggestion may carry, in the order they are offered to the model. */
export const EXERCISE_NAMES: string[] = EXERCISES.map(([name]) => name);

const key = (value: string) => value.toLowerCase().replace(/[^a-z]+/g, "");

/** The list's own spelling of an exercise name, or null when the name is not on the list. */
export function pinnedExercise(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const wanted = key(value);
  return (wanted && EXERCISES.find(([name]) => key(name) === wanted)?.[0]) || null;
}

/**
 * The Spotter movement the camera can watch for a pinned exercise, or null when Spotter has none for it.
 * Only exercises whose form the existing Squat and Pushup rules judge correctly are listed: a knee push-up,
 * for one, bends the legs that the Pushup rule expects straight.
 */
const SPOTTER_MOVEMENT: Record<string, "Squat" | "Pushup"> = {
  "Slow bodyweight squat": "Squat",
  "Barbell squat": "Squat",
  "Goblet squat": "Squat",
  "Push-up": "Pushup",
};

export function spotterMovementFor(value: unknown): "Squat" | "Pushup" | null {
  const name = pinnedExercise(value);
  return (name && Object.prototype.hasOwnProperty.call(SPOTTER_MOVEMENT, name) && SPOTTER_MOVEMENT[name]) || null;
}

/** Joints each pinned exercise puts real load on. Deliberately wide: when in doubt, the joint is listed. */
type Joint = "knee" | "lower back" | "shoulder" | "wrist" | "neck";
const LOADS: Record<Joint, readonly string[]> = {
  knee: ["Slow bodyweight squat", "Barbell squat", "Goblet squat", "Wall sit", "Lunge", "Reverse lunge", "Step-up", "Mountain climber", "Burpee", "Step jack", "Marching high knees", "Jump rope", "Kettlebell swing", "Kettlebell deadlift", "Child's pose"],
  "lower back": ["Barbell squat", "Goblet squat", "Dumbbell bent-over row", "Triceps kickback", "Plank", "Side plank", "Crunch", "Bicycle crunch", "Lying leg raise", "Russian twist", "Superman", "Mountain climber", "Burpee", "Kettlebell swing", "Kettlebell deadlift", "Cobra stretch"],
  shoulder: ["Push-up", "Knee push-up", "Chair dip", "Bench press", "Inverted row", "Dumbbell shoulder press", "Lateral raise", "Dumbbell bent-over row", "Triceps kickback", "Plank", "Side plank", "Bird dog", "Mountain climber", "Burpee", "Kettlebell swing"],
  wrist: ["Push-up", "Knee push-up", "Chair dip", "Bench press", "Dumbbell shoulder press", "Plank", "Side plank", "Bird dog", "Mountain climber", "Burpee", "Cobra stretch"],
  neck: ["Barbell squat", "Dumbbell shoulder press", "Crunch", "Bicycle crunch", "Russian twist", "Superman", "Cobra stretch"],
};

/**
 * The flagged joint a pinned exercise loads ("knee"), or null when it loads none of the profile's flags.
 * Used to hold back the "How to do it" steps: a squat guide is not offered to someone with a flagged knee.
 */
export function flaggedJointLoadedBy(exercise: unknown, injuryFlags: readonly string[] | null | undefined): Joint | null {
  const name = pinnedExercise(exercise);
  if (!name || !injuryFlags) return null;
  const flags = injuryFlags.filter((f): f is string => typeof f === "string").map((f) => f.toLowerCase().replace(/[_-]+/g, " "));
  const flagged = (joint: Joint) => flags.some((f) => f.includes(joint === "lower back" ? "back" : joint));
  for (const joint of Object.keys(LOADS) as Joint[]) if (flagged(joint) && LOADS[joint].includes(name)) return joint;
  return null;
}

/**
 * The pinned exercise a sentence names in Latin letters ("3 सेट Goblet squat करें" gives "Goblet squat"),
 * or null. Only for suggestions saved without their tag: the longest name wins, so "Reverse lunge" is not
 * read as "Lunge", and a name must stand as whole words, so "plank" inside "planking" does not count.
 */
export function exerciseNamedIn(text: unknown): string | null {
  if (typeof text !== "string") return null;
  const flat = ` ${text.slice(0, 600).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;
  let found: string | null = null;
  let foundLength = 0;
  for (const [name] of EXERCISES) {
    const wanted = name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (wanted.length <= foundLength) continue;
    if (flat.includes(` ${wanted} `) || flat.includes(` ${wanted}s `)) {
      found = name;
      foundLength = wanted.length;
    }
  }
  return found;
}

// --- reading a wger entry -----------------------------------------------------------

function decode(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&deg;/gi, "°");
}

/** Markup to plain text: tags dropped, entities read, invisible and broken characters removed. */
function plain(html: string): string {
  // eslint-disable-next-line no-control-regex
  return decode(html.replace(/<[^>]*>/g, " ")).replace(/[\u0000-\u001f\u007f\u200b-\u200f\ufeff\ufffd<>]/g, " ").replace(/\s+/g, " ").trim();
}

const MAX_STEPS = 12;
const MAX_STEP_CHARS = 500;
const MAX_INTRO_CHARS = 400;

/**
 * A wger description as an opening line and a list of steps.
 * - An entry with a list of three or more items: the list is the steps, and the text before it (often the
 *   starting position) is the opening line.
 * - Any other entry is one paragraph of instructions, so it is cut into sentences and has no opening line.
 */
export function stepsFrom(html: string): { intro: string; steps: string[] } {
  const clean = html.replace(/\[\d{1,3}\]/g, " ");
  const items = [...clean.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => plain(m[1])).filter((item) => item.length >= 3);
  if (items.length >= 3) {
    const before = plain(clean.slice(0, clean.search(/<(ol|ul)[\s>]/i)))
      .replace(/\s*(steps|instructions|movement|how to do it|notes \(instructions\))\s*:?\s*$/i, "")
      .trim();
    return { intro: before.slice(0, MAX_INTRO_CHARS), steps: items.slice(0, MAX_STEPS).map((item) => item.slice(0, MAX_STEP_CHARS)) };
  }
  const steps: string[] = [];
  for (const part of plain(clean).split(/(?<=[.!?])\s+/)) {
    const step = part.trim().replace(/^steps\s*:\s*/i, "");
    if (step.length < 3) continue;
    // A piece split off by an abbreviation ("1 sec." / "etc.") or starting mid-sentence goes back onto the step before it.
    const last = steps[steps.length - 1];
    if (last && (!/^[A-Z0-9"']/.test(step) || /\b(sec|approx|aka|etc|e\.g|i\.e)\.$/i.test(last))) {
      steps[steps.length - 1] = `${last} ${step}`.slice(0, MAX_STEP_CHARS);
      continue;
    }
    if (steps.length >= MAX_STEPS) break;
    steps.push(step.slice(0, MAX_STEP_CHARS));
  }
  return { intro: "", steps };
}

const MUSCLE_IMAGE = /^https:\/\/wger\.de\/static\/images\/muscles\/(main|secondary)\/muscle-\d{1,3}\.[0-9a-f]{6,40}\.svg$/;

function muscles(value: unknown, kind: "main" | "secondary"): ExerciseMuscle[] {
  if (!Array.isArray(value)) return [];
  const out: ExerciseMuscle[] = [];
  for (const raw of value.slice(0, 12)) {
    if (typeof raw !== "object" || raw === null) continue;
    const m = raw as Record<string, unknown>;
    const name = plain(typeof m.name_en === "string" && m.name_en.trim() ? m.name_en : typeof m.name === "string" ? m.name : "").slice(0, 40);
    const image = kind === "main" ? m.image_url_main : m.image_url_secondary;
    if (!name || typeof image !== "string" || !MUSCLE_IMAGE.test(image) || !image.includes(`/${kind}/`)) continue;
    out.push({ name, front: m.is_front === true, image });
  }
  return out;
}

/** The guide for one pinned exercise from a wger "exerciseinfo" answer, or null when anything is off. */
export function parseExercise(body: unknown, name: string): ExerciseGuide | null {
  const pin = EXERCISES.find(([n]) => n === name);
  if (!pin || typeof body !== "object" || body === null) return null;
  const [, id, wgerName] = pin;
  const e = body as Record<string, unknown>;
  if (e.id !== id || !Array.isArray(e.translations)) return null;
  const english = (e.translations as Record<string, unknown>[]).find((t) => t && typeof t === "object" && t.language === 2);
  // The id must still be the exercise that was read when it was pinned.
  if (!english || typeof english.name !== "string" || key(english.name) !== key(wgerName)) return null;
  const { intro, steps } = typeof english.description === "string" ? stepsFrom(english.description) : { intro: "", steps: [] };
  if (steps.length === 0) return null;
  const licence = (e.license as { short_name?: unknown } | null)?.short_name;
  const licenceLink = (e.license as { url?: unknown } | null)?.url;
  const credited = typeof e.license_author === "string" ? plain(e.license_author).slice(0, 60) : "";
  const author = /@|https?:|www\./i.test(credited) ? "" : credited;
  return {
    name,
    title: plain(english.name).slice(0, 60),
    intro,
    steps,
    main: muscles(e.muscles, "main"),
    also: muscles(e.muscles_secondary, "secondary"),
    licence: typeof licence === "string" && /^[A-Za-z0-9 .-]{2,20}$/.test(licence) ? licence : "an open licence",
    licenceUrl:
      typeof licenceLink === "string" && /^https?:\/\/creativecommons\.org\/[a-z0-9./-]{1,60}$/i.test(licenceLink)
        ? licenceLink.replace(/^http:/, "https:")
        : null,
    author: author || null,
    url: `https://wger.de/en/exercise/${id}/view/`,
  };
}

// --- lookup, with a small cache ---------------------------------------------------------

const SERVICE = "https://wger.de/api/v2/exerciseinfo";
const TIMEOUT_MS = 2500;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const FAILED_TTL_MS = 5 * 60 * 1000;

// At most one entry per pinned exercise, so the cache cannot grow past the list.
const cache = new Map<string, { value: ExerciseGuide | null; expires: number }>();
const flight = createSingleFlight<ExerciseGuide | null>();

/**
 * The guide for an exercise name, or null (not on the list, no answer, or the entry has changed).
 * Never throws. An answer is kept for a day, a failure for five minutes.
 */
export async function exerciseGuide(value: unknown, serviceUrl: string = SERVICE): Promise<ExerciseGuide | null> {
  const name = pinnedExercise(value);
  if (!name) return null;
  const hit = cache.get(name);
  if (hit && hit.expires > Date.now()) return hit.value;
  return flight.run(`${serviceUrl}|${name}`, () => fetchGuide(name, serviceUrl));
}

async function fetchGuide(name: string, serviceUrl: string): Promise<ExerciseGuide | null> {
  const id = EXERCISES.find(([n]) => n === name)![1];
  let guide: ExerciseGuide | null = null;
  try {
    const res = await safeExternalFetch(
      `${serviceUrl}/${id}/`,
      { headers: { Accept: "application/json", "User-Agent": "MudraCoach/0.1" } },
      TIMEOUT_MS
    );
    if (res.ok) guide = parseExercise(await res.json(), name);
  } catch {
    guide = null;
  }
  cache.set(name, { value: guide, expires: Date.now() + (guide ? FOUND_TTL_MS : FAILED_TTL_MS) });
  return guide;
}
