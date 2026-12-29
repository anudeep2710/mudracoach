"use client";

import React, { useEffect, useRef, useState } from "react";
import { Play, Square } from "lucide-react";
import { langTag } from "@/lib/format";
import { getLanguageByCode, INDIAN_LANGUAGES, isEnglish } from "@/lib/languages";
import { cueTextFor } from "@/lib/pose/cueText";

// The languages with their own button. Every other supported language is in the select.
const FEATURED_CODES = ["hi-IN", "te-IN", "ta-IN", "kn-IN", "bn-IN", "en-IN"];
const FEATURED = FEATURED_CODES.map(getLanguageByCode);
const OTHERS = INDIAN_LANGUAGES.filter((l) => !FEATURED_CODES.includes(l.code));

const SAMPLES = [
  { cue: "squat_knee_protect", label: "Squat warning" },
  { cue: "desk_slouching", label: "Desk posture warning" },
] as const;

type SampleCue = (typeof SAMPLES)[number]["cue"];

/** Plays the coach's bundled recordings on the signed-out page. Static files only: no account and no AI call. */
export default function VoiceSampler() {
  const [code, setCode] = useState("hi-IN");
  const [cue, setCue] = useState<SampleCue>("squat_knee_protect");
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stop = () => {
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(false);
  };

  useEffect(
    () => () => {
      audioRef.current?.pause();
      audioRef.current = null;
    },
    []
  );

  // Runs inside the tap itself: phones refuse sound that starts any later.
  const play = (nextCode: string, nextCue: SampleCue) => {
    stop();
    setCode(nextCode);
    setCue(nextCue);
    setFailed(false);
    setPlaying(true);
    const audio = new Audio(`/voice/${nextCode}/${nextCue}.mp3`);
    audioRef.current = audio;
    // A recording that was replaced or stopped must not change what the current one shows.
    const finish = (didFail: boolean) => {
      if (audioRef.current !== audio) return;
      audioRef.current = null;
      setPlaying(false);
      setFailed(didFail);
    };
    audio.onended = () => finish(false);
    audio.onerror = () => finish(true);
    audio.play().catch(() => finish(true));
  };

  const language = getLanguageByCode(code);
  const isOther = OTHERS.some((l) => l.code === code);

  return (
    <section className="card space-y-3 p-4" aria-labelledby="voice-sampler-title">
      <h2 id="voice-sampler-title" className="section-title">
        Hear the coach in your language
      </h2>

      <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap">
        {FEATURED.map((l) => (
          <button
            key={l.code}
            type="button"
            className="chip"
            aria-pressed={code === l.code}
            aria-label={l.name === l.nativeName ? `${l.name}: play` : `${l.nativeName}: play in ${l.name}`}
            title={l.name}
            onClick={() => play(l.code, cue)}
          >
            <span lang={langTag(l.code)} className="native">
              {l.nativeName}
            </span>
          </button>
        ))}
        <select
          className="field col-span-3 sm:w-auto"
          aria-label="Play in another language"
          value={isOther ? code : ""}
          onChange={(e) => {
            if (e.target.value) play(e.target.value, cue);
          }}
        >
          <option value="" disabled>
            More languages
          </option>
          {OTHERS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.nativeName} ({l.name})
            </option>
          ))}
        </select>
      </div>

      <div className="well flex items-center gap-3 p-3">
        <button
          type="button"
          className="btn btn-primary btn-square shrink-0"
          aria-label={playing ? "Stop" : `Play in ${language.name}`}
          onClick={() => (playing ? stop() : play(code, cue))}
        >
          {playing ? <Square /> : <Play />}
        </button>
        <div className="min-w-0">
          <p className="text-xs text-ink-3" aria-live="polite">
            {failed ? "Could not play this recording. Try again." : playing ? `Playing in ${language.name}` : language.name}
          </p>
          <p lang={langTag(code)} className="native break-words text-sm font-medium text-ink">
            {cueTextFor(cue, code)}
          </p>
          {!isEnglish(code) && <p className="text-xs text-ink-2">{cueTextFor(cue, "en-IN")}</p>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Which warning to hear">
        {SAMPLES.map((s) => (
          <button key={s.cue} type="button" className="chip" aria-pressed={cue === s.cue} onClick={() => play(code, s.cue)}>
            {s.label}
          </button>
        ))}
      </div>

      <p className="text-xs text-ink-3">Voice recorded with Sarvam Bulbul. No sign-up needed.</p>
    </section>
  );
}
