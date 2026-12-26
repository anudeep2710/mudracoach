// How the profile's coaching style changes the coach's voice. One table for both voices: the browser's
// own (speed and pitch) and Sarvam Bulbul (pace).

export interface VoiceStyle {
  /** Browser voice speed; 1 is the voice's normal speed. */
  rate: number;
  /** Browser voice pitch; 1 is the voice's normal pitch. */
  pitch: number;
  /** Sarvam Bulbul speaking pace; 1 is normal. */
  pace: number;
}

const NORMAL: VoiceStyle = { rate: 1, pitch: 1, pace: 1 };

/** Keyed by the stored coaching tone (see COACHING_TONES in lib/types.ts); the label is what Profile shows. */
const STYLES: Record<string, VoiceStyle> = {
  supportive: NORMAL, // "Encouraging"
  tough_love: { rate: 1.08, pitch: 0.95, pace: 1.08 }, // "Direct": brisk and a little lower
  calm: { rate: 0.9, pitch: 0.95, pace: 0.92 }, // "Calm": slower
  energetic: { rate: 1.1, pitch: 1.08, pace: 1.1 }, // "Upbeat": faster and brighter
};

/** An unknown or missing tone speaks in the normal voice. */
export function voiceStyle(tone: unknown): VoiceStyle {
  return (typeof tone === "string" && Object.prototype.hasOwnProperty.call(STYLES, tone) && STYLES[tone]) || NORMAL;
}
