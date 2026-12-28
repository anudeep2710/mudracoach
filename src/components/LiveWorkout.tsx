"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, EyeOff, Info, Mic, PersonStanding, Play, RefreshCw, RotateCcw, Square, TriangleAlert, Volume2, VolumeX, X } from "lucide-react";
import { langTag } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";
import type { CueKey } from "@/lib/pose/rules";

// The parts laid around the camera during a set, on every screen size. The phone or laptop stands two to three
// metres away, so the count and the correction are large, and everything to tap is at the bottom edge.
// Nothing is laid over the picture: the user has to see their whole body in it.

/** Changes the coaching language without leaving the set. A native list, so it works over a full-screen picture. */
export function VoiceLanguageSelect({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="btn btn-stage btn-sm native max-w-28 px-2"
      aria-label="Coaching language"
      title="Coaching language"
    >
      {INDIAN_LANGUAGES.map((lang) => (
        <option key={lang.code} value={lang.code} lang={langTag(lang.code)}>
          {lang.nativeName}
        </option>
      ))}
    </select>
  );
}

export function LiveTopBar({
  title,
  language,
  repSound,
  onToggleRepSound,
  canFlip,
  onFlip,
  onClose,
}: {
  title: string;
  /** The language picker. */
  language: React.ReactNode;
  repSound: boolean;
  onToggleRepSound: () => void;
  canFlip: boolean;
  onFlip: () => void;
  onClose: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  // The button that opened this screen is hidden now, so the keyboard and screen reader continue from here.
  useEffect(() => closeRef.current?.focus({ preventScroll: true }), []);
  return (
    <div className="flex items-center gap-2 px-2 py-0.5">
      <button ref={closeRef} type="button" onClick={onClose} className="btn btn-stage btn-square" aria-label="Stop camera">
        <X />
      </button>
      <div className="min-w-0 flex-1">
        <h2 className="live-title line-clamp-2 text-sm font-medium leading-[18px] text-stage-ink">{title}</h2>
      </div>
      {language}
      <button type="button" onClick={onToggleRepSound} className="btn btn-stage btn-square" aria-pressed={repSound} aria-label="Rep sound">
        {repSound ? <Volume2 /> : <VolumeX />}
      </button>
      <button type="button" onClick={onFlip} disabled={!canFlip} className="btn btn-stage btn-square" aria-label="Flip camera">
        <RefreshCw />
      </button>
    </div>
  );
}

/** Each cue in at most three words, for the colour band. The full sentence stays below it in the user's language. */
const BAND_WORDS: Record<CueKey, string> = {
  good_form: "Good form",
  body_not_visible: "Cannot see you",
  get_in_position: "Get in position",
  turn_side_on: "Turn side-on",
  squat_too_deep: "Not so deep",
  squat_knee_protect: "Shallower squat",
  squat_back_rounding: "Chest up",
  pushup_hips_sagging: "Lift your hips",
  pushup_hips_piking: "Lower your hips",
  pushup_hands_position: "Hands under shoulders",
  pushup_shoulder_depth: "Not so low",
  surya_plank_sagging: "Hold your core",
  surya_fold_bend_knees: "Bend knees slightly",
  surya_knee_too_deep: "Bend knee less",
  surya_arms_bent: "Arms straight up",
  head_out_of_line: "Head in line",
  desk_neck_forward: "Head back",
  desk_slouching: "Sit tall",
  desk_shoulders_uneven: "Level your shoulders",
  desk_hand_raised: "Lower your hand",
  desk_looking_up: "Lower your chin",
  desk_looking_down: "Lift your head",
  desk_head_turned: "Face forward",
  desk_head_tilted: "Head straight",
  desk_leaning_side: "Sit straight",
};

/** The form in one colour, sign and phrase, readable from across the room. */
export function FormBand({ cueKey, paused }: { cueKey: CueKey; /** Words shown when the form is not being judged. */ paused: string | null }) {
  const unseen = cueKey === "body_not_visible";
  const tone = paused || unseen || cueKey === "get_in_position" || cueKey === "turn_side_on" ? "idle" : cueKey === "good_form" ? "ok" : "warn";
  const Icon = tone === "ok" ? Check : tone === "warn" ? TriangleAlert : unseen && !paused ? EyeOff : Info;
  return (
    <div className="live-band" data-tone={tone}>
      <Icon aria-hidden="true" />
      <span>{paused ?? BAND_WORDS[cueKey]}</span>
    </div>
  );
}

/** The one number that matters from across the room: reps or seconds held, or the rest that is left. */
export function LiveFigure({ label, value, goal }: { label: string; value: React.ReactNode; goal?: string }) {
  // Three characters ("120", "45s") need a smaller size to leave room for the words beside them.
  const long = typeof value !== "number" || value > 99;
  return (
    <div className="shrink-0 text-stage-ink">
      <div className="text-sm leading-4 text-stage-ink-2">
        {label}
        {goal && ` of ${goal}`}
      </div>
      <div className="live-count figure" data-long={long || undefined}>
        {value}
      </div>
    </div>
  );
}

/** A small action under the picture: a sign with its word below, tall enough for a thumb. */
function LiveAction({ icon, word, ...button }: { icon: React.ReactNode; word: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...button} className="btn btn-stage live-action h-14 w-[60px] shrink-0 flex-col gap-1 px-0 text-xs data-[live=true]:bg-accent-ink">
      {icon}
      <span>{word}</span>
    </button>
  );
}

export interface LivePanelProps {
  starting: boolean;
  /** The large count, or the rest timer. */
  figure: React.ReactNode;
  /** A short confirmation such as "Session saved.", shown for a few seconds. */
  notice: string | null;
  tone: string;
  status: string;
  /** The language `status` is written in. */
  statusLang: string;
  /** The coach's last spoken line, in the user's language. */
  cue: string | null;
  cueLang: string;
  onReplay: () => void;
  /** Short facts such as "Target reached". */
  messages: React.ReactNode;
  resting: boolean;
  onSkipRest: () => void;
  saving: boolean;
  onSave: () => void;
  onReset: () => void;
  checking: boolean;
  onCheckForm: () => void;
  callsLeft: number | null;
  recording: boolean;
  transcribing: boolean;
  onMic: () => void;
  onDiscardRecording: () => void;
  /** What would be lost by leaving now, for example "8 reps". Null when nothing would be. */
  leaving: string | null;
  onSaveAndLeave: () => void;
  onLeave: () => void;
  onStay: () => void;
  /** Same as the X, spelled out where there is room for it. */
  onStop: () => void;
}

export function LivePanel(p: LivePanelProps) {
  if (p.leaving) {
    return (
      <div role="alertdialog" aria-label="Save this set?" onKeyDown={(e) => e.key === "Escape" && p.onStay()} className="space-y-3 px-4 pb-4 pt-3">
        <p className="text-xl leading-7 text-stage-ink">Save {p.leaving} before you stop?</p>
        <button type="button" autoFocus onClick={p.onSaveAndLeave} disabled={p.saving} className="btn btn-live h-14 w-full text-base">
          {p.saving ? "Saving set" : "Save and stop"}
        </button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={p.onStay} className="btn btn-stage btn-lg">
            Keep going
          </button>
          <button type="button" onClick={p.onLeave} disabled={p.saving} className="btn btn-stage btn-lg">
            Stop without saving
          </button>
        </div>
      </div>
    );
  }

  const showCue = p.cue !== null && !p.recording && !p.transcribing && !p.starting && !p.resting && !p.notice;
  const text = p.recording
    ? "Listening. Tap the square to send."
    : p.transcribing
    ? "Reading what you said"
    : p.starting
    ? "Starting camera"
    : p.notice ?? (p.resting ? "Rest. Your next rep starts a new set." : p.status);

  return (
    <div className="flex flex-col gap-2 px-4 pb-3 pt-2">
      {/* The height is held, so the picture and the buttons do not move when the wording changes. */}
      <div className="live-read flex items-center gap-4">
        {p.figure}
        {showCue ? (
          <>
            <p lang={p.cueLang} className="live-words native min-w-0 flex-1 text-base text-stage-ink">
              {p.cue}
            </p>
            <button type="button" onClick={p.onReplay} className="btn btn-stage btn-square shrink-0" aria-label="Replay">
              <Play />
            </button>
          </>
        ) : (
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="dot mt-1.5 size-3 shrink-0" data-tone={p.recording ? "stage-bad" : p.notice ? "stage-ok" : p.starting || p.resting ? "stage-idle" : p.tone} />
            <p lang={text === p.status ? p.statusLang : undefined} className="live-words native text-lg leading-6 text-stage-ink">{text}</p>
          </div>
        )}
      </div>
      <p role="status" className="sr-only">
        {p.notice}
      </p>
      {p.messages}

      <div className="flex gap-2">
        {p.recording ? (
          <button type="button" onClick={p.onDiscardRecording} className="btn btn-stage h-14 min-w-0 flex-1 text-base">
            Discard recording
          </button>
        ) : p.resting ? (
          <button type="button" onClick={p.onSkipRest} className="btn btn-live h-14 min-w-0 flex-1 text-base">
            Skip rest
          </button>
        ) : (
          <button type="button" onClick={p.onSave} disabled={p.saving || p.starting} className="btn btn-live h-14 min-w-0 flex-1 px-2 text-base">
            {p.saving ? "Saving set" : "Save set"}
          </button>
        )}
        {!p.recording && (
          <>
            <LiveAction icon={<PersonStanding />} word={p.checking ? "Wait" : "Form"} aria-label={p.checking ? "Checking" : "Check form"} onClick={p.onCheckForm} disabled={p.checking || p.starting} />
            <LiveAction icon={<RotateCcw />} word="Reset" aria-label="Reset count" onClick={p.onReset} disabled={p.starting} />
          </>
        )}
        <LiveAction
          icon={p.recording ? <Square /> : <Mic />}
          word={p.recording ? "Send" : "Speak"}
          aria-label={p.recording ? "Stop recording and send" : "Speak to your spotter"}
          data-live={p.recording}
          onClick={p.onMic}
          disabled={p.transcribing}
        />
      </div>
      <button type="button" onClick={p.onStop} className="btn btn-stage btn-lg hidden w-full lg:inline-flex">
        Stop camera
      </button>
      {p.callsLeft !== null && p.callsLeft <= 3 && (
        <p className="text-[13px] text-stage-ink-2">
          {p.callsLeft === 0 ? "No AI calls left right now. Rep counting still works." : `Check form uses up to 3 AI calls. ${p.callsLeft} left right now.`}
        </p>
      )}
    </div>
  );
}

/** Seconds left until `endsAt`, for the large figure. The clock time keeps it right in a slowed tab. */
export function RestCountdown({ endsAt, onEnd }: { endsAt: number; onEnd: () => void }) {
  const secondsLeft = () => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
  const [left, setLeft] = useState(secondsLeft);
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;
  useEffect(() => {
    const timer = window.setInterval(() => {
      const seconds = secondsLeft();
      setLeft(seconds);
      if (seconds > 0) return;
      window.clearInterval(timer);
      onEndRef.current();
    }, 250);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- secondsLeft reads only endsAt
  }, [endsAt]);
  return <span role="timer">{left}s</span>;
}
