// Recorded audio of the fixed cue sentences, so a warning starts at once and costs no AI call. The files are
// made by scripts/make-voice-clips.mjs. A clip counts only while it says exactly what the table says now.

import { cueTextFor } from "@/lib/pose/cueText";
import type { CueKey } from "@/lib/pose/rules";
import { VOICE_CLIPS } from "./voiceClipList";

export function clipUrlFor(cueKey: CueKey, languageCode: string, clips: Record<string, string> = VOICE_CLIPS): string | null {
  const name = `${languageCode}/${cueKey}`;
  return clips[name] === cueTextFor(cueKey, languageCode) ? `/voice/${name}.wav` : null;
}
