import {
  checkedLines, cuesFor, linesInEnglish, linesPrompt, linesSchema, LIST_SCHEMA, readBackPrompt, readLines, readList, readSummary, sameSummary, SUMMARY_SCHEMA, summaryPrompt,
  type Lines, type SetSummaryInput,
} from "@/lib/coachLines";
import { getLanguageByCode, isEnglish } from "@/lib/languages";
import type { CueKey, ExerciseName } from "@/lib/pose/rules";

// Who words the coach's sentences: Sarvam 105B first, Groq only when Sarvam gives nothing usable. Both answers go
// through the same checks (lib/coachLines.ts). One author per set, so `wordedBy` is always true.
// The services are passed in, so the order can be tested without a network.

export type WordedBy = "sarvam" | "groq";
type Answer = { ok: true; content: string } | { ok: false; reason: string };
type Failure = { ok: false; reason: string };

export interface Services {
  sarvam: (prompt: string, name: string, schema: object, timeoutMs: number) => Promise<Answer>;
  groq: (prompt: string, name: string, schema: object) => Promise<Answer>;
  translate: (lines: readonly string[], languageName: string) => Promise<{ ok: true; lines: string[] } | Failure>;
}

/** Longest wait for Sarvam's warnings, both rounds together, before Groq is asked. Measured at 0.6 to 1 s a round. */
export const WARNINGS_LIMIT_MS = 6_000;
/** Longest wait for Sarvam's summary or read-back before Groq is asked. Measured at 0.2 to 0.5 s. */
export const SHORT_LIMIT_MS = 4_000;
/** A second round is not worth starting with less time than this. */
const MIN_ROUND_MS = 1_500;
/** Groq's sentences are reused only this long, so that one bad moment does not keep Sarvam from writing later. */
const GROQ_KEEP_MS = 10 * 60 * 1000;

interface Saved<T> {
  value: T;
  wordedBy: WordedBy;
  at: number;
}

// The same sentences serve everyone who does this exercise in this language. The English ones are kept too, so a
// refused translation does not cost a second writing call later. Exercises times languages: a few dozen at most.
const englishLines = new Map<ExerciseName, Saved<[CueKey, string][]>>();
const finishedLines = new Map<string, Saved<Lines>>();

const fresh = <T>(saved: Saved<T> | undefined): Saved<T> | null =>
  saved && (saved.wordedBy === "sarvam" || Date.now() - saved.at < GROQ_KEEP_MS) ? saved : null;

/** Warnings that are ready at no cost, or null. */
export function savedWarnings(exercise: ExerciseName, languageCode: string): { lines: Lines; wordedBy: WordedBy } | null {
  const saved = fresh(finishedLines.get(`${exercise}|${languageCode}`));
  return saved && { lines: saved.value, wordedBy: saved.wordedBy };
}

/** One author's warnings that passed the checks. What is missing is asked for once more, from the same author. */
async function askWarnings(ask: Services["groq"], exercise: ExerciseName, hasTime: () => boolean) {
  const lines: [CueKey, string][] = [];
  let reason = "The sentences did not pass the checks.";
  for (let round = 0; round < 2; round++) {
    const missing = cuesFor(exercise).filter((key) => !lines.some(([cue]) => cue === key));
    if (missing.length === 0 || (round > 0 && !hasTime())) break;
    const answer = await ask(linesPrompt(exercise, missing), "warnings", linesSchema(missing));
    if (answer.ok) lines.push(...readLines(answer.content, exercise));
    else reason = answer.reason;
  }
  return { lines, reason };
}

async function writeEnglish(services: Services, exercise: ExerciseName): Promise<Saved<[CueKey, string][]> | Failure> {
  const saved = fresh(englishLines.get(exercise));
  if (saved) return saved;

  const endsAt = Date.now() + WARNINGS_LIMIT_MS;
  const bySarvam = await askWarnings((prompt, name, schema) => services.sarvam(prompt, name, schema, endsAt - Date.now()), exercise, () => endsAt - Date.now() > MIN_ROUND_MS);
  let written: Saved<[CueKey, string][]> = { value: bySarvam.lines, wordedBy: "sarvam", at: Date.now() };
  if (written.value.length === 0) {
    const byGroq = await askWarnings(services.groq, exercise, () => Date.now() < endsAt + 2_000);
    written = { value: byGroq.lines, wordedBy: "groq", at: Date.now() };
  }
  if (written.value.length === 0) return { ok: false, reason: bySarvam.reason };
  englishLines.set(exercise, written);
  return written;
}

/** Writes the warnings, translates them, and keeps those that still mean the same when read back in English. */
export async function writeWarnings(services: Services, exercise: ExerciseName, languageCode: string): Promise<{ ok: true; lines: Lines; wordedBy: WordedBy } | Failure> {
  const written = await writeEnglish(services, exercise);
  if ("ok" in written) return written;
  const { value: english, wordedBy } = written;
  const finish = (lines: Lines) => {
    finishedLines.set(`${exercise}|${languageCode}`, { value: lines, wordedBy, at: written.at });
    console.info(`[spotter] ${exercise}|${languageCode}: worded by ${wordedBy}, ${Object.values(lines).flat().length} of ${english.length} sentences kept`);
    return { ok: true as const, lines, wordedBy };
  };
  if (isEnglish(languageCode)) return finish(linesInEnglish(english));

  const { name } = getLanguageByCode(languageCode);
  const native = await services.translate(english.map(([, text]) => text), name);
  if (!native.ok) return native;

  // The reader is not shown the English, so it cannot simply repeat what was meant.
  const prompt = readBackPrompt(name, native.lines);
  const read = (answer: Answer) => (answer.ok ? readList(answer.content, native.lines.length) : null);
  const back =
    read(await services.sarvam(prompt, "read_back", LIST_SCHEMA, SHORT_LIMIT_MS)) ?? read(await services.groq(prompt, "read_back", LIST_SCHEMA));
  if (!back) return { ok: false, reason: "The translations could not be checked, so they are not used." };
  const lines = checkedLines(english, native.lines, back);
  if (Object.keys(lines).length === 0) return { ok: false, reason: "No translation passed the meaning check." };
  return finish(lines);
}

/** Words what the device counted in a set, and translates it. */
export async function writeSummary(services: Services, input: SetSummaryInput, languageCode: string): Promise<{ ok: true; summary: string; wordedBy: WordedBy } | Failure> {
  const prompt = summaryPrompt(input);
  const read = (answer: Answer) => (answer.ok ? readSummary(answer.content, input) : null);
  const first = await services.sarvam(prompt, "summary", SUMMARY_SCHEMA, SHORT_LIMIT_MS);
  let english = read(first);
  let wordedBy: WordedBy = "sarvam";
  if (!english) {
    english = read(await services.groq(prompt, "summary", SUMMARY_SCHEMA));
    wordedBy = "groq";
  }
  if (!english) return { ok: false, reason: first.ok ? "The summary did not match what was measured, so it is not used." : first.reason };
  console.info(`[spotter] summary worded by ${wordedBy}`);
  if (isEnglish(languageCode)) return { ok: true, summary: english, wordedBy };

  const native = await services.translate([english], getLanguageByCode(languageCode).name);
  if (!native.ok) return native;
  if (!sameSummary(english, native.lines[0])) return { ok: false, reason: "The translation changed the numbers, so it is not used." };
  return { ok: true, summary: native.lines[0], wordedBy };
}
