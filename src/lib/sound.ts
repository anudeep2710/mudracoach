// Short sounds made by the browser itself: no audio file, no network, no AI call.

const STORE_KEY = "mudracoach:rep-sound";

type AudioContextCtor = typeof AudioContext;
let context: AudioContext | null = null;

function audioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (context) return context;
  const Ctor: AudioContextCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextCtor }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    context = new Ctor();
  } catch {
    context = null;
  }
  return context;
}

/** The choice is remembered on this device. Sounds are on until the user turns them off. */
export function repSoundEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setRepSoundEnabled(on: boolean): void {
  try {
    window.localStorage.setItem(STORE_KEY, on ? "on" : "off");
  } catch {
    // Private mode or storage turned off: the choice simply lasts until the page is closed.
  }
}

/**
 * Browsers only let a page make sound after a tap. Call this from one (Start camera, the sound switch)
 * so the first rep can be heard.
 */
export function primeSound(): void {
  const ctx = audioContext();
  if (ctx && ctx.state === "suspended") void ctx.resume().catch(() => undefined);
}

/** One soft note: quick to rise, about a fifth of a second to fade, so it never clicks. */
function note(ctx: AudioContext, frequency: number, startAt: number, lengthSec: number, peak: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(frequency, startAt);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(peak, startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + lengthSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + lengthSec + 0.02);
}

/** The sound of one counted rep. Does nothing where the browser cannot make sound. */
export function playRepChime(): void {
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
  try {
    const now = ctx.currentTime;
    note(ctx, 880, now, 0.16, 0.18);
    note(ctx, 1320, now + 0.045, 0.2, 0.1);
  } catch {
    // A sound that fails must never disturb the rep count.
  }
}
