"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Play, RefreshCw, RotateCcw, Square, Volume2, VolumeX, X } from "lucide-react";

// The parts laid over and around the camera when a set is done on a phone. The phone stands two to three
// metres away, so the count and the correction are large, and everything to tap is at the bottom edge.

export function LiveTopBar({
  title,
  repSound,
  onToggleRepSound,
  canFlip,
  onFlip,
  onClose,
}: {
  title: string;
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
    <div className="flex items-center gap-2 px-3 py-2">
      <button ref={closeRef} type="button" onClick={onClose} className="btn btn-stage btn-square" aria-label="Stop camera">
        <X />
      </button>
      <h2 className="min-w-0 flex-1 truncate text-base font-medium text-stage-ink">{title}</h2>
      <button type="button" onClick={onToggleRepSound} className="btn btn-stage btn-square" aria-pressed={repSound} aria-label="Rep sound">
        {repSound ? <Volume2 /> : <VolumeX />}
      </button>
      <button type="button" onClick={onFlip} disabled={!canFlip} className="btn btn-stage btn-square" aria-label="Flip camera">
        <RefreshCw />
      </button>
    </div>
  );
}

/** The one number that matters from across the room: reps or seconds held, or the rest that is left. */
export function LiveFigure({ label, value, goal }: { label: string; value: React.ReactNode; goal?: string }) {
  return (
    <div className="pointer-events-none absolute bottom-3 left-3 rounded-2xl border border-stage-line bg-stage-raised/90 px-4 pb-3 pt-2 text-stage-ink">
      <div className="text-sm text-stage-ink-2">{label}</div>
      <div className="figure flex items-baseline gap-2 leading-none">
        <span className="text-[88px] leading-[0.9] landscape:text-[72px]">{value}</span>
        {goal && <span className="text-2xl text-stage-ink-2">/ {goal}</span>}
      </div>
    </div>
  );
}

export interface LivePanelProps {
  starting: boolean;
  tone: string;
  status: string;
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
}

export function LivePanel(p: LivePanelProps) {
  if (p.leaving) {
    return (
      <div role="alertdialog" aria-label="Save this set?" className="space-y-3 px-4 pb-4 pt-3">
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

  return (
    <div className="flex flex-col gap-3 px-4 pb-4 pt-3">
      {/* The height is held, so the buttons do not move under a thumb when the wording changes. */}
      <div className="flex min-h-14 items-start gap-3">
        <span className="dot mt-2 size-3" data-tone={p.starting || p.resting ? "stage-idle" : p.recording ? "stage-bad" : p.tone} />
        <p className="text-xl leading-7 text-stage-ink">
          {p.recording ? "Listening. Tap the square to send." : p.transcribing ? "Reading what you said" : p.starting ? "Starting camera" : p.resting ? "Rest. Your next rep starts a new set." : p.status}
        </p>
      </div>

      {p.cue && !p.recording && (
        <div className="flex items-center gap-3 rounded-lg border border-stage-line bg-stage-raised py-1 pl-3 pr-1">
          <p lang={p.cueLang} className="native line-clamp-2 min-w-0 flex-1 text-base text-stage-ink">
            {p.cue}
          </p>
          <button type="button" onClick={p.onReplay} className="btn btn-stage btn-square border-transparent" aria-label="Replay">
            <Play />
          </button>
        </div>
      )}
      {p.messages}

      <div className="flex gap-2">
        {p.resting ? (
          <button type="button" onClick={p.onSkipRest} className="btn btn-live h-14 flex-1 text-base">
            Skip rest
          </button>
        ) : (
          <button type="button" onClick={p.onSave} disabled={p.saving || p.starting} className="btn btn-live h-14 flex-1 text-base">
            {p.saving ? "Saving set" : "Save set"}
          </button>
        )}
        <button
          type="button"
          onClick={p.onMic}
          disabled={p.transcribing}
          data-live={p.recording}
          className="btn btn-stage size-14 rounded-full p-0 data-[live=true]:bg-accent-ink"
          aria-label={p.recording ? "Stop recording and send" : "Speak to your spotter"}
        >
          {p.recording ? <Square /> : <Mic />}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {p.recording ? (
          <button type="button" onClick={p.onDiscardRecording} className="btn btn-stage btn-lg col-span-2">
            Discard recording
          </button>
        ) : (
          <>
            <button type="button" onClick={p.onCheckForm} disabled={p.checking || p.starting} className="btn btn-stage btn-lg">
              {p.checking ? "Checking" : "Check form"}
            </button>
            <button type="button" onClick={p.onReset} disabled={p.starting} className="btn btn-stage btn-lg">
              <RotateCcw className="max-[359px]:hidden" />
              Reset count
            </button>
          </>
        )}
      </div>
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
