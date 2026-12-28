// Recorded audio of the fixed cue sentences and the rep numbers, so they start at once and cost no AI call. The
// files are made by scripts/make-voice-clips.mjs. A clip counts only while it says exactly what the table says now.

import { clipTextsFor, cueTextFor } from "@/lib/pose/cueText";
import type { CueKey } from "@/lib/pose/rules";
import { VOICE_CLIPS } from "./voiceClipList";

export function clipUrlFor(cueKey: CueKey, languageCode: string, clips: Record<string, string> = VOICE_CLIPS): string | null {
  const name = `${languageCode}/${cueKey}`;
  return clips[name] === cueTextFor(cueKey, languageCode) ? `/voice/${name}.mp3` : null;
}

/** The recording of a sentence that is one of the fixed ones, word for word. */
export function clipUrlForText(text: string, languageCode: string, clips: Record<string, string> = VOICE_CLIPS): string | null {
  const key = Object.entries(clipTextsFor(languageCode)).find(([, words]) => words === text)?.[0];
  return key && clips[`${languageCode}/${key}`] === text ? `/voice/${languageCode}/${key}.mp3` : null;
}

/** The recorded number for a rep count, or null when there is none: above 20, or not recorded in this language. */
export function repClipUrlFor(reps: number, languageCode: string, clips: Record<string, string> = VOICE_CLIPS): string | null {
  const word = clipTextsFor(languageCode)[`n${reps}`];
  const name = `${languageCode}/n${reps}`;
  return word && clips[name] === word ? `/voice/${name}.mp3` : null;
}

/** Clips already fetched, as addresses in memory, so a number is said on the rep and not after a download. */
const ready = new Map<string, string>();
const loading = new Set<string>();

/** Fetches a language's clips ahead of time. A clip that fails is tried again the next time this is called. */
export function loadClips(languageCode: string): void {
  for (const [name, text] of Object.entries(clipTextsFor(languageCode))) {
    const url = `/voice/${languageCode}/${name}.mp3`;
    if (VOICE_CLIPS[`${languageCode}/${name}`] !== text || ready.has(url) || loading.has(url)) continue;
    loading.add(url);
    void fetch(url)
      .then(async (res) => {
        if (res.ok) ready.set(url, URL.createObjectURL(await res.blob()));
      })
      .catch(() => undefined)
      .finally(() => loading.delete(url));
  }
}

/** The fetched copy of a clip when there is one, else its address on the site. */
export const clipSource = (url: string): string => ready.get(url) ?? url;

let number: HTMLAudioElement | null = null;

export function stopRepNumber(): void {
  const audio = number;
  number = null;
  audio?.pause();
}

/** Says a rep's number. False when it has no clip, or the clip has not arrived yet: a late number would be wrong. */
export function sayRepNumber(reps: number, languageCode: string, onFail: () => void): boolean {
  const url = repClipUrlFor(reps, languageCode);
  const source = url && ready.get(url);
  if (!source) return false;
  stopRepNumber();
  const audio = new Audio(source);
  number = audio;
  audio.play().catch(() => {
    if (number === audio) onFail(); // not when a correction or the next number cut it short
  });
  return true;
}

/**
 * Which wording a live correction is spoken in. Groq's line (null when there is none) is spoken when the browser
 * has a free voice for the language, or when no recorded sentence exists. Otherwise null: speak the recorded one.
 */
export function wordingToSpeak(groqLine: string | null, hasFreeVoice: boolean, hasClip: boolean): string | null {
  return hasFreeVoice || !hasClip ? groqLine : null;
}
