"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Info, Mic, Play, Square, Volume2, VolumeX, Wind, X } from "lucide-react";
import type { UseCoachResult, VoiceCue } from "@/hooks/useCoach";
import { FormBand, LiveFigure, LivePanel, LiveTopBar, RestCountdown, VoiceLanguageSelect } from "@/components/LiveWorkout";
import DailyTargetBar from "@/components/DailyTargetBar";
import UiText from "@/components/UiText";
import { cameraErrorKey, type UiKey } from "@/lib/uiText";
import RestTimer from "@/components/RestTimer";
import TodayPanel from "@/components/TodayPanel";
import type { UsePoseEngineResult } from "@/hooks/usePoseEngine";
import * as api from "@/lib/api";
import { langTag, lowerList, sentenceCase } from "@/lib/format";
import type { IndianLanguage } from "@/lib/languages";
import type { OutdoorNow } from "@/lib/outdoor";
import { cueTextFor } from "@/lib/pose/cueText";
import { EXERCISES, FRONT_ADVISORY, parseInjuryFlags, type CueKey, type ExerciseName } from "@/lib/pose/rules";
import type { PoseTelemetry } from "@/lib/pose/telemetry";
import { SMALL_SCREEN, useMediaQuery } from "@/hooks/useMediaQuery";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  dismissFramingTip,
  framingTipDismissed,
  HOLD_TARGET_SECONDS,
  NO_SET_PREFS,
  readSetPrefs,
  REP_TARGETS,
  REST_OPTIONS,
  writeSetPrefs,
  type SetPrefs,
} from "@/lib/setPrefs";
import { playRepChime } from "@/lib/sound";
import type { DocumentScan, UserProfile, UserQuota } from "@/lib/types";

/** Marks the extra history entry that lets Back be asked about before it ends a set. */
const BACK_GUARD = "mudracoachSet";
const onGuard = () => Boolean((window.history.state as Record<string, unknown> | null)?.[BACK_GUARD]);

/** How long a tip stays on the full-screen set. */
const LIVE_TIP_MS = 12_000;

/** Whose voice was heard with a cue. A recording says the ready-made sentence, whatever words are on the screen. */
function voiceCredit(cue: VoiceCue | null): string | null {
  if (cue?.spokenBy === "browser") return "voice: your browser";
  if (cue?.spokenBy !== "bulbul") return null;
  return cue.recorded ? "voice: ready-made Sarvam Bulbul recording" : "voice: Sarvam Bulbul";
}

/** The camera checks that lib/pose/rules.ts makes stricter for these injury flags, in this exercise. */
function stricterChecks(exercise: ExerciseName, flags: readonly string[]): string | null {
  const { leftKnee, rightKnee, lowerBack, shoulders, neck } = parseInjuryFlags(flags);
  const knee = leftKnee || rightKnee;
  const checks: Record<ExerciseName, [boolean, string, string][]> = {
    Squat: [[knee, "knee", "squat depth"], [lowerBack, "lower back", "forward lean"]],
    Pushup: [[shoulders, "shoulders", "push-up depth"], [lowerBack, "lower back", "hip sag"]],
    "Surya Namaskar": [[knee, "knee", "knee bend"], [lowerBack, "lower back", "hip sag"]],
    "Desk Posture": [[neck, "neck", "side-view head position"], [lowerBack, "lower back", "side-view slouching"], [shoulders, "shoulders", "shoulder level"]],
  };
  const used = checks[exercise].filter(([flagged]) => flagged);
  if (used.length === 0) return null;
  const list = (words: string[]) => words.join(", ").replace(/, ([^,]*)$/, " and $1");
  return `For your flagged ${list(used.map((c) => c[1]))}, the camera checks ${list(used.map((c) => c[2]))} more strictly.`;
}

interface SpotterWorkspaceProps {
  user: UserProfile;
  quota: UserQuota | null;
  language: IndianLanguage;
  onLanguageChange: (code: string) => void;
  exercise: ExerciseName;
  onExerciseChange: (ex: ExerciseName) => void;
  engine: UsePoseEngineResult;
  coach: UseCoachResult;
  onCheckForm: () => void;
  /** Whether a short sound plays each time a rep is counted. */
  repSound: boolean;
  onToggleRepSound: () => void;
  onStartCamera: () => void;
  /** Opens a saved scan on the Scan tab. */
  onOpenScan: (scan: DocumentScan) => void;
}

/** A line of text that changes several times a second cannot be read, so a new one must first last this long. */
const STEADY_MS = { still: 350, moving: 150 };

function useSteadyCue(cueKey: CueKey, exercise: ExerciseName): CueKey {
  const [shown, setShown] = useState({ cueKey, exercise });
  const waitMs = exercise === "Desk Posture" ? STEADY_MS.still : STEADY_MS.moving;
  useEffect(() => {
    const timer = window.setTimeout(() => setShown({ cueKey, exercise }), waitMs);
    return () => window.clearTimeout(timer);
  }, [cueKey, exercise, waitMs]);
  return shown.exercise === exercise ? shown.cueKey : cueKey;
}

export default function SpotterWorkspace({
  user,
  quota,
  language,
  onLanguageChange,
  exercise,
  onExerciseChange,
  engine,
  coach,
  onCheckForm,
  repSound,
  onToggleRepSound,
  onStartCamera,
  onOpenScan,
}: SpotterWorkspaceProps) {
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [outdoor, setOutdoor] = useState<OutdoorNow | null>(null);
  const [outdoorBusy, setOutdoorBusy] = useState(false);
  const [outdoorError, setOutdoorError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const shouldSubmitRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      shouldSubmitRef.current = false;
      chunksRef.current = [];
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const { telemetry } = engine;
  const isDesk = exercise === "Desk Posture";
  const nativeLang = langTag(language.code);
  const word = (k: UiKey, n?: number) => <UiText k={k} code={language.code} n={n} />;

  // In the user's language. The English line behind it carries the numbers.
  const steadyCue = useSteadyCue(telemetry.cueKey, telemetry.exercise);
  // Until the live camera has followed a person once, nothing on screen may call the form good.
  const [personSeen, setPersonSeen] = useState(false);
  const cameraOn = engine.camera === "on";
  const following = cameraOn && telemetry.source === "live" && telemetry.tracked;
  useEffect(() => {
    if (!cameraOn) setPersonSeen(false);
    else if (following) setPersonSeen(true);
  }, [cameraOn, following]);
  const shownCue: CueKey = cameraOn && !personSeen && steadyCue !== "turn_side_on" ? "get_in_position" : steadyCue;
  const status = {
    tone:
      shownCue === "good_form" || shownCue === "get_in_position"
        ? "stage-ok"
        : shownCue === "body_not_visible" || shownCue === "turn_side_on"
        ? "stage-idle"
        : telemetry.cueKey === shownCue && telemetry.status === "alert"
        ? "stage-bad"
        : "stage-warn",
    label: telemetry.source === "live" ? coach.warningText(shownCue) : cueTextFor(shownCue, language.code),
    detail: telemetry.formHint,
  };

  // Facing the camera, the reminder is the same request the spotter makes elsewhere, so it has a translation.
  const advisory = !telemetry.advisory
    ? null
    : telemetry.advisory === FRONT_ADVISORY
    ? { text: cueTextFor("turn_side_on", language.code), lang: nativeLang }
    : { text: telemetry.advisory, lang: undefined };

  const metrics = [
    { label: telemetry.primaryMetricLabel, value: telemetry.primaryMetricValue },
    { label: telemetry.secondaryMetricLabel, value: telemetry.secondaryMetricValue },
  ].filter((m): m is { label: string; value: number } => Boolean(m.label) && m.value !== null);

  const discardRecording = () => {
    shouldSubmitRef.current = false;
    chunksRef.current = [];
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
  };

  const toggleVoiceCommand = async () => {
    coach.unlockVoice(); // before any waiting: the spoken answer comes seconds after this tap
    if (recording) {
      shouldSubmitRef.current = true;
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      shouldSubmitRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const submit = shouldSubmitRef.current && mountedRef.current;
        shouldSubmitRef.current = false;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (submit && blob.size > 0) void coach.sendVoiceCommand(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      if (mountedRef.current) {
        setMicError("Mic access is off. Try an example below or allow microphone access in your browser.");
      }
    }
  };

  const checkForm = () => {
    coach.unlockVoice();
    onCheckForm();
  };

  const handleSimulateDrift = () => {
    coach.unlockVoice();
    engine.setDemoScenario("drift");
    setTimeout(() => {
      void coach.evaluateForm({ pose: engine.getSnapshot(), autoSpeak: true });
    }, 120);
  };

  const handleSimulateAligned = () => {
    coach.unlockVoice();
    engine.setDemoScenario("good");
    setTimeout(() => {
      void coach.evaluateForm({ pose: engine.getSnapshot(), autoSpeak: true });
    }, 120);
  };

  const checkOutdoorConditions = () => {
    if (outdoorBusy) return;
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setOutdoorError("Location is not available in this browser.");
      return;
    }
    setOutdoorBusy(true);
    setOutdoorError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await api.getOutdoorNow(pos.coords.latitude, pos.coords.longitude);
          if (!mountedRef.current) return;
          if (res.ok && res.data.outdoor) {
            setOutdoor(res.data.outdoor);
          } else {
            setOutdoorError("Could not get air and heat conditions just now.");
          }
        } finally {
          if (mountedRef.current) setOutdoorBusy(false);
        }
      },
      () => {
        if (!mountedRef.current) return;
        setOutdoorBusy(false);
        setOutdoorError("Location is off. Allow it in your browser to check air and heat.");
      },
      { enableHighAccuracy: false, timeout: 6000, maximumAge: 600000 }
    );
  };

  // --- Set target, rest timer and auto-save ---------------------------------

  const [prefs, setPrefs] = useState<SetPrefs>(NO_SET_PREFS);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [tipOpen, setTipOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // An answer from the coach is inside "More" on a phone, so it opens when there is one to read.
  useEffect(() => {
    if (coach.coach) setMoreOpen(true);
  }, [coach.coach]);
  useEffect(() => {
    const saved = readSetPrefs();
    setPrefs(saved);
    setPrefsOpen(saved.restSeconds > 0);
    setTipOpen(!framingTipDismissed());
  }, []);
  const changePrefs = (patch: Partial<SetPrefs>) => {
    const next = { ...prefs, ...patch };
    if (next.targetReps === 0) next.autoSave = false;
    setPrefs(next);
    writeSetPrefs(next);
  };

  // Open by itself before the first set, and whenever the user asks for it.
  const [setupAsked, setSetupAsked] = useState(false);
  const setupOpen = setupAsked || (tipOpen && coach.stats?.totalSessions === 0);
  const closeSetup = () => {
    dismissFramingTip();
    setTipOpen(false);
    setSetupAsked(false);
  };

  const [restEndsAt, setRestEndsAt] = useState<number | null>(null);
  const [restDone, setRestDone] = useState(false);
  // Finished sets whose automatic save failed live in the coach, so leaving this tab does not lose them.
  const unsaved = coach.unsavedSets;
  const [holdSaved, setHoldSaved] = useState(false);
  const savingSetRef = useRef(false);
  /** The target is acted on once per set. It re-arms when the count is back below the target. */
  const targetHitRef = useRef(false);
  /** The counter must be seen at zero before new reps can end the rest. */
  const restArmedRef = useRef(false);

  const target = prefs.targetReps === 0 ? 0 : isDesk ? HOLD_TARGET_SECONDS : prefs.targetReps;
  const liveCount = telemetry.source !== "live" || telemetry.exercise !== exercise ? 0 : isDesk ? telemetry.holdSeconds : telemetry.reps;
  const targetReached = target > 0 && liveCount >= target;

  const startRest = () => {
    setRestDone(false);
    if (prefs.restSeconds === 0) return;
    restArmedRef.current = false;
    setRestEndsAt(Date.now() + prefs.restSeconds * 1000);
  };

  const handleSaveSet = async () => {
    if (savingSetRef.current) return;
    savingSetRef.current = true;
    try {
      const pose = engine.getSnapshot();
      if (await coach.saveSession(pose)) {
        void coach.finishSet(pose);
        engine.resetCounter();
        startRest();
      }
    } finally {
      savingSetRef.current = false;
    }
  };

  /** The counter restarts at once, so the next set is never mixed into this one while it is being saved. */
  const autoSaveSet = async () => {
    const pose = engine.getSnapshot();
    savingSetRef.current = true;
    // Started first: it reads the measured form score, which finishSet clears.
    const saving = coach.saveSession(pose, { keepOnFailure: true });
    void coach.finishSet(pose);
    engine.resetCounter();
    startRest();
    try {
      const ok = await saving;
      if (mountedRef.current && ok && pose.exercise === "Desk Posture") setHoldSaved(true);
    } finally {
      savingSetRef.current = false;
    }
  };

  const retryUnsaved = async () => {
    if (unsaved.length === 0 || savingSetRef.current) return;
    savingSetRef.current = true;
    try {
      await coach.retryUnsavedSets();
    } finally {
      savingSetRef.current = false;
    }
  };

  useEffect(() => {
    if (!targetReached) {
      targetHitRef.current = false;
      return;
    }
    if (targetHitRef.current || savingSetRef.current) return;
    // Someone sitting at a desk would save a hold every 45 seconds for hours, so a hold is saved once per start.
    if (!prefs.autoSave || (isDesk && holdSaved)) return;
    targetHitRef.current = true;
    void autoSaveSet();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs on each new reading; the rest is read as it stands
  }, [targetReached, telemetry, prefs.autoSave, holdSaved]);

  // The next rep ends the rest by itself: no tap is needed to start the next set.
  useEffect(() => {
    if (liveCount === 0) restArmedRef.current = true;
    else if (restArmedRef.current && !isDesk) {
      setRestEndsAt(null);
      setRestDone(false);
    }
  }, [liveCount, isDesk]);

  // A new movement or a stopped camera starts clean.
  useEffect(() => {
    setRestEndsAt(null);
    setRestDone(false);
    setHoldSaved(false);
  }, [exercise, engine.source]);

  const resetCount = () => {
    coach.dropSet();
    engine.resetCounter();
    setHoldSaved(false);
  };

  const prefsSummary = [
    prefs.restSeconds > 0 ? `${prefs.restSeconds}s rest` : null,
    prefs.autoSave ? "auto-save" : null,
  ].filter(Boolean);

  // --- The set: the camera takes the whole screen, on a phone and on a laptop ---

  const smallScreen = useMediaQuery(SMALL_SCREEN);
  const immersive = engine.camera !== "off";
  useWakeLock(engine.camera !== "off");
  const [confirmLeave, setConfirmLeave] = useState(false);
  const nothingToSave = liveCount === 0 || (isDesk && holdSaved);
  useEffect(() => {
    if (!immersive || nothingToSave) setConfirmLeave(false);
  }, [immersive, nothingToSave]);
  // A tip is about the moment it was given, so it leaves the set after a while, and a correction leaves as
  // soon as the form is right again. The page itself keeps the last one for later.
  const [tipFresh, setTipFresh] = useState(false);
  useEffect(() => {
    if (!coach.voiceCue) return;
    setTipFresh(true);
    const timer = window.setTimeout(() => setTipFresh(false), LIVE_TIP_MS);
    return () => window.clearTimeout(timer);
  }, [coach.voiceCue]);
  // Out of view, getting back in view matters more than a correction. A reply the user asked for always shows.
  const stillWrong = telemetry.tracked && telemetry.status !== "good";
  const sameFault = !coach.voiceCue?.cueKey || coach.voiceCue.cueKey === telemetry.cueKey;
  const liveTip = coach.voiceCue && tipFresh && (!coach.voiceCue.auto || (stillWrong && sameFault)) ? coach.voiceCue.text : null;
  const stopRequested = () => {
    if (nothingToSave) engine.stopCamera();
    else setConfirmLeave(true);
  };
  // The Back button or gesture asks the same question. While the camera runs, one extra history entry with the
  // same address takes the Back press, so the screen stays and the count is still there to save.
  const stopRequestedRef = useRef(stopRequested);
  stopRequestedRef.current = stopRequested;
  const nothingToSaveRef = useRef(nothingToSave);
  nothingToSaveRef.current = nothingToSave;
  const guardedRef = useRef(false);
  useEffect(() => {
    const addGuard = () => window.history.pushState({ [BACK_GUARD]: true }, "", window.location.href);
    if (!immersive) {
      // Stopped by a button: take the extra entry away again, so Back works as usual.
      if (guardedRef.current && onGuard()) window.history.back();
      guardedRef.current = false;
      return;
    }
    guardedRef.current = true;
    if (!onGuard()) addGuard();
    const address = window.location.href;
    const onBack = () => {
      if (onGuard() || window.location.href !== address) return;
      if (!nothingToSaveRef.current) addGuard();
      stopRequestedRef.current();
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [immersive, exercise]);
  const saveAndStop = async () => {
    if (savingSetRef.current) return;
    savingSetRef.current = true;
    try {
      // On failure the set stays on screen with the reason, so it can be tried again.
      if (await coach.saveSession(engine.getSnapshot())) engine.stopCamera();
    } finally {
      savingSetRef.current = false;
    }
  };
  const endRest = () => {
    setRestEndsAt(null);
    setRestDone(true);
    if (repSound) playRepChime();
  };

  const source = coach.warningSource;
  /** Who wrote the words on screen, and whose voice was heard with them. */
  const wordsCredit = (wordedBy: api.WordedBy | null | undefined, cue: VoiceCue | null) => {
    const voice = voiceCredit(cue);
    if (!wordedBy) return cue?.recorded ? "Ready-made sentence · voice recorded with Sarvam Bulbul" : voice ? `Ready-made sentence · ${voice}` : "Ready-made sentence";
    return `${wordedBy === "sarvam" ? "Worded by Sarvam 105B" : "Backup wording"}${voice ? ` · ${voice}` : ""}`;
  };
  /** What is being prepared, while no sentence is on screen. */
  const preparing = engine.source !== "live" ? null : source.state === "writing" ? "Writing your warnings" : source.state === "written" ? "Your warnings are ready" : null;
  // A coach reply is neither a written warning nor a ready-made one, so only its voice is credited.
  const cueCredit = !coach.voiceCue ? preparing : coach.voiceCue.auto || coach.voiceCue.wordedBy || coach.voiceCue.recorded ? wordsCredit(coach.voiceCue.wordedBy, coach.voiceCue) : voiceCredit(coach.voiceCue);
  const screenCredit =
    liveTip !== null
      ? cueCredit
      : stillWrong || coach.warningWordedBy(shownCue)
      ? wordsCredit(coach.warningWordedBy(shownCue), null)
      : preparing;
  /** The reply was ready but the phone did not let it sound, so the user is told which button plays it. */
  const unheard = coach.voiceCue?.unheard === true;

  const setMessages = (
    <div role="status" className={`space-y-2 empty:hidden ${immersive ? "text-base text-stage-ink-2" : "text-[13px] text-ink-2"}`}>
      {restDone && <p>Rest is over. Start your next set when you are ready.</p>}
      {targetReached && !prefs.autoSave && <p>Target reached. Save the set, or keep going.</p>}
      {isDesk && holdSaved && prefs.autoSave && <p>Hold saved. Choose Reset count to time another one.</p>}
    </div>
  );

  const unsavedNotice = unsaved.length > 0 && (
    <div role="alert" className="card flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px] text-ink">
      <span>
        {unsaved.length > 1
          ? `${unsaved.length} sets were not saved: ${unsaved.map(({ input, holdSeconds }) => (input.exercise === "Desk Posture" ? `${holdSeconds}s hold` : `${input.reps} ${sentenceCase(input.exercise)}`)).join(", ")}.`
          : unsaved[0].input.exercise === "Desk Posture"
          ? `Your ${unsaved[0].holdSeconds}s hold was not saved.`
          : `Your set of ${unsaved[0].input.reps} ${sentenceCase(unsaved[0].input.exercise)} was not saved.`}
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={() => void retryUnsaved()} disabled={coach.busy.saving} className="btn btn-secondary btn-sm">
          Try again
        </button>
        <button type="button" onClick={coach.discardUnsavedSets} className="btn btn-ghost btn-sm">
          Discard
        </button>
      </span>
    </div>
  );

  const outdoorCheck = user.workoutSetting === "outdoor_park" && (
    <section className="card flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      {outdoor ? (
        <div className="min-w-0 space-y-0.5 text-[13px]">
          <div className="flex flex-wrap items-center gap-2 font-medium text-ink">
            <span
              className="dot"
              data-tone={outdoor.level === "good" ? "ok" : outdoor.level === "avoid" ? "bad" : "warn"}
            />
            <span>
              {outdoor.level === "good" ? "Good" : outdoor.level === "avoid" ? "Stay in" : "Take care"}
            </span>
            <span className="font-normal text-ink-2">
              · Air {outdoor.aqi} ({outdoor.airLabel}) · Feels like {outdoor.feelsLikeC}°C ·{" "}
              <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                Weather data by Open-Meteo.com
              </a>
            </span>
          </div>
          <p className="text-ink-2">{outdoor.hint}</p>
        </div>
      ) : (
        <div className="min-w-0 text-[13px]">
          <div className="flex items-center gap-2 font-medium text-ink">
            <Wind className="size-4 text-ink-3" />
            <span>Training outside? Check air and heat near you</span>
          </div>
          <p className="mt-0.5 text-ink-3">
            {outdoorError || "Uses your rough location, rounded to about 11 km. Not saved."}
          </p>
        </div>
      )}
      <button
        type="button"
        onClick={checkOutdoorConditions}
        disabled={outdoorBusy}
        className="btn btn-secondary btn-sm shrink-0 self-start sm:self-center"
      >
        {outdoorBusy ? "Checking…" : outdoor ? "Refresh" : "Check now"}
      </button>
    </section>
  );

  const cameraErrorName = engine.cameraError && cameraErrorKey(engine.cameraError);
  const cameraErrorText = cameraErrorName ? word(cameraErrorName) : engine.cameraError;
  const cameraProblem = smallScreen && engine.cameraError && (
    <div role="alert" className="card flex items-start gap-2 px-4 py-3 text-[13px] text-ink">
      <span className="dot mt-1.5" data-tone="warn" />
      <span>{cameraErrorText}</span>
    </div>
  );

  const setupSteps = setupOpen && (
    <section aria-label="Set up your camera" className="card flex items-start justify-between gap-3 px-4 py-3">
      <ol className="list-decimal space-y-1 pl-4 text-[13px] text-ink-2">
        <li>{word("setup_step_place")}</li>
        <li>{word("setup_step_side")}</li>
        <li>{word("setup_step_light")}</li>
      </ol>
      <button
        type="button"
        onClick={closeSetup}
        className="btn btn-ghost btn-sm btn-square -mr-2 shrink-0"
        aria-label="Dismiss camera setup tip"
      >
        <X />
      </button>
    </section>
  );

  const stricter = stricterChecks(exercise, user.injuryFlags);
  const context = [
    `Cues in ${language.name}`,
    user.injuryFlags.length > 0 ? `Focus area: ${lowerList(user.injuryFlags)}` : null,
  ].filter(Boolean);

  const replyAlreadyInLang =
    coach.coach?.mode === "live" && coach.coach.languageCode === language.code;

  const aiCallsLeft = quota
    ? Math.max(
        0,
        quota.limitLifetime !== null
          ? Math.min(quota.limitToday - quota.usedToday, quota.limitLifetime - quota.usedLifetime)
          : quota.limitToday - quota.usedToday
      )
    : null;

  const cueText =
    coach.voiceCue?.text || `Tap Check form or speak in ${language.name} for a cue`;

  const seeCorrection = (
    <button
      type="button"
      onClick={handleSimulateDrift}
      disabled={coach.busy.evaluating}
      className={smallScreen ? "btn btn-secondary btn-lg w-full" : "btn btn-secondary"}
    >
      See a correction
    </button>
  );

  const formActions = (
    <>
          <div className="flex flex-wrap items-end justify-between gap-4">
            {metrics.length === 0 ? (
              <p className="text-[13px] text-ink-3">Angles appear once you are in frame</p>
            ) : (
              <dl className="flex items-end gap-8">
                {metrics.map((m) => (
                  <div key={m.label}>
                    <dt className="text-[13px] text-ink-2">{m.label}</dt>
                    <dd className="figure mt-1 text-[28px] leading-none text-ink">{m.value}°</dd>
                  </div>
                ))}
              </dl>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {engine.source === "demo" && (
                <>
                  {!smallScreen && seeCorrection}
                  <button
                    type="button"
                    onClick={handleSimulateAligned}
                    disabled={coach.busy.evaluating}
                    className="btn btn-secondary"
                  >
                    See steady form
                  </button>
                </>
              )}
              <button type="button" onClick={checkForm} disabled={coach.busy.evaluating} className="btn btn-secondary">
                {coach.busy.evaluating
                  ? "Checking"
                  : engine.source === "demo"
                  ? "Try a sample form check"
                  : "Check form"}
              </button>
            </div>
          </div>
          <p className="text-xs text-ink-3">
            {aiCallsLeft === 0
              ? quota && quota.limitLifetime !== null && quota.usedLifetime >= quota.limitLifetime
                ? "You have used all coach questions on this account. Rep counting and spoken corrections still work."
                : "More coach questions tomorrow. Rep counting and spoken corrections still work."
              : aiCallsLeft !== null && aiCallsLeft <= 3
              ? `Form check uses up to 3 AI calls · ${aiCallsLeft} left right now.`
              : "Form check uses up to 3 AI calls. On-device rep counting and drift cues are always free."}
          </p>
    </>
  );

  const targetChoice = (
              <div className="space-y-1">
                <div className="label" id="set-target-label">
                  {word(isDesk ? "target_hold" : "target_reps")}
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="set-target-label">
                  {isDesk ? (
                    <>
                      <button type="button" aria-pressed={prefs.targetReps === 0} onClick={() => changePrefs({ targetReps: 0 })} className="chip">
                        {word("off")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={prefs.targetReps > 0}
                        onClick={() => changePrefs({ targetReps: prefs.targetReps || REP_TARGETS[0] })}
                        className="chip"
                      >
                        {HOLD_TARGET_SECONDS}s
                      </button>
                    </>
                  ) : (
                    [0, ...REP_TARGETS].map((n) => (
                      <button key={n} type="button" aria-pressed={prefs.targetReps === n} onClick={() => changePrefs({ targetReps: n })} className="chip">
                        {n === 0 ? word("off") : n}
                      </button>
                    ))
                  )}
                </div>
              </div>
  );

  const restChoice = (
    <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="label" id="rest-label">
                  Rest after a saved set
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-labelledby="rest-label">
                  {[0, ...REST_OPTIONS].map((n) => (
                    <button key={n} type="button" aria-pressed={prefs.restSeconds === n} onClick={() => changePrefs({ restSeconds: n })} className="chip">
                      {n === 0 ? word("off") : `${n}s`}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex min-h-10 items-center gap-3 text-[13px] text-ink-2 sm:col-span-2">
                <input
                  type="checkbox"
                  checked={prefs.autoSave}
                  disabled={prefs.targetReps === 0}
                  onChange={(e) => changePrefs({ autoSave: e.target.checked })}
                  className="size-6 shrink-0 accent-accent"
                />
                Save the set by itself when the target is reached on the live camera
              </label>
    </div>
  );

  const talkCard = (
          <section data-tour="voice-coach" className="card space-y-4 p-5">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={toggleVoiceCommand}
                disabled={coach.busy.voice}
                data-live={recording}
                className="btn btn-primary btn-lg size-12 shrink-0 rounded-full p-0"
                aria-label={recording ? "Stop recording and send" : "Speak to your spotter"}
              >
                {recording ? <Square /> : <Mic />}
              </button>

              <div className="min-w-0">
                <h2 className="section-title flex items-center gap-2">
                  {recording && <span className="dot bg-accent" />}
                  {recording ? word("speak_listening") : coach.busy.voice ? "Transcribing" : word("speak_title")}
                </h2>
                <p className="text-[13px] text-ink-2">
                  {word("speak_about")}
                </p>
                {recording && (
                  <button type="button" onClick={discardRecording} className="btn btn-ghost btn-sm mt-2 -ml-2">
                    Discard recording
                  </button>
                )}
              </div>
            </div>

            {micError && (
              <p role="alert" className="text-[13px] text-ink-2">
                {micError}
              </p>
            )}

            {coach.voiceCommand?.transcript && (
              <div className="well px-3 py-2">
                <div className="text-xs text-ink-3">You said</div>
                <p className="native mt-1 text-sm text-ink">&ldquo;{coach.voiceCommand.transcript}&rdquo;</p>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-xs text-ink-3">Or try one</div>
              <button
                type="button"
                onClick={() => void coach.quickCoachPrompt(language.sampleVoiceCommand)}
                disabled={coach.busy.evaluating}
                className="btn btn-secondary h-auto w-full justify-start whitespace-normal px-3 py-2 text-left text-[13px] font-normal"
              >
                &ldquo;{language.sampleVoiceCommand}&rdquo;
              </button>
              <button
                type="button"
                onClick={() => void coach.quickCoachPrompt(`Finished 3 sets of ${exercise}. What should I eat?`)}
                disabled={coach.busy.evaluating}
                className="btn btn-secondary h-auto w-full justify-start whitespace-normal px-3 py-2 text-left text-[13px] font-normal"
              >
                &ldquo;Finished 3 sets. What should I eat?&rdquo;
              </button>
            </div>
          </section>
  );

  const planCard = (
          <section className="card space-y-4 p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="section-title">Coaching plan</h2>
              <button
                type="button"
                onClick={() => void coach.translateReply(language.code)}
                disabled={!coach.coach || coach.busy.translating}
                className="btn btn-secondary btn-sm"
              >
                <Volume2 className="text-ink-3" />
                {coach.busy.translating ? (
                  "Translating"
                ) : replyAlreadyInLang ? (
                  <span>Play reply</span>
                ) : (
                  <span>
                    Translate and play in <span lang={nativeLang}>{language.nativeName}</span>
                  </span>
                )}
              </button>
            </div>

            {coach.coach && unheard && (
              <p role="alert" className="well flex items-center gap-2 px-3 py-2 text-sm font-medium text-ink">
                <Volume2 className="size-4 shrink-0" />
                {replyAlreadyInLang ? "Tap Play reply to hear the voice" : "Tap Translate and play to hear the voice"}
              </p>
            )}

            {coach.coach ? (
              <>
                <p lang={coach.translation?.text ? nativeLang : undefined} className="native text-sm text-ink">
                  {coach.translation?.text || coach.coach.reply}
                </p>

                <dl className="divide-y divide-line border-y border-line text-[13px]">
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-ink-2">
                      {coach.coach.swappedExercise && coach.coach.swappedExercise !== exercise ? "Suggested swap" : "Exercise"}
                    </dt>
                    <dd className="text-right font-medium text-ink">{coach.coach.swappedExercise || exercise}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-ink-2">After training, eat</dt>
                    <dd className="text-right font-medium text-ink">{coach.coach.indianNutritionSwap}</dd>
                  </div>
                </dl>
              </>
            ) : (
              <p className="text-[13px] text-ink-2">
                Run a form check or tap the mic when a joint feels tight. Your spotter adapts the exercise and
                post-workout fuel to your profile.
              </p>
            )}
          </section>
  );

  const startCard = (
    <section aria-label="Start a set" data-tour="spotter-stage" className={smallScreen ? "space-y-4" : "card space-y-4 p-5"}>
      <button type="button" onClick={onStartCamera} className="btn btn-primary h-14 w-full text-base">
        <Camera />
        {word("start_camera")}
      </button>
      {/* Without a sidebar a camera problem is explained under the button. On a laptop it is in the picture. */}
      {cameraProblem}
      {smallScreen && engine.source === "demo" && seeCorrection}
      {targetChoice}
      <button type="button" aria-expanded={setupOpen} onClick={() => (setupOpen ? closeSetup() : setSetupAsked(true))} className="btn btn-secondary btn-lg w-full">
        {word(smallScreen ? "setup_phone" : "setup_camera")}
      </button>
      {setupSteps}
      <p className="text-xs text-ink-3">The figure is a sample. Its reps are not saved.</p>
    </section>
  );

  return (
    <div className="flex flex-col gap-6 max-lg:gap-4" data-live-workout={immersive || undefined}>
      {/* Title names the context: the exercise being spotted */}
      <div className="flex flex-col justify-between gap-4 max-lg:gap-3 md:flex-row md:items-end">
        <div>
          <h1 className="page-title">{sentenceCase(exercise)}</h1>
          <p className="page-sub">
            {context.join(" · ")}
            {context.length === 1 && !user.activePhysioNote && ". Prop your phone against your water bottle and step back"}
          </p>
          {(stricter || user.activePhysioNote) && (
            <p className="page-sub">{[stricter, user.activePhysioNote ? "Your physio note guides the coach's replies." : null].filter(Boolean).join(" ")}</p>
          )}
          {!smallScreen && engine.camera === "off" && (
            <p className="page-sub">
              Reviewing at a desk? Pick Desk posture to test live tracking from your chair, or open See a correction to watch the demo figure.
            </p>
          )}
        </div>

        <div className="seg no-scrollbar w-full sm:w-auto sm:shrink-0 sm:flex-nowrap [&>button]:whitespace-nowrap max-sm:flex-nowrap max-sm:justify-between max-sm:overflow-x-auto max-sm:[&>button]:px-2 max-[389px]:grid max-[389px]:grid-cols-2" role="group" aria-label="Exercise">
          {EXERCISES.map((ex) => (
            <button key={ex} type="button" aria-pressed={ex === exercise} onClick={() => onExerciseChange(ex)}>
              {sentenceCase(ex)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6">
        {/* The stage: the one rich moment on this screen */}
        <div className="min-w-0 space-y-4">
          <div className={immersive ? "live-stage bg-stage" : "overflow-hidden rounded-2xl bg-stage"}>
            {immersive && (
              <LiveTopBar
                title={sentenceCase(exercise)}
                repSound={repSound}
                onToggleRepSound={onToggleRepSound}
                language={<VoiceLanguageSelect value={language.code} onChange={onLanguageChange} />}
                canFlip={engine.camera === "on"}
                onFlip={() => void engine.toggleFacing()}
                onClose={stopRequested}
              />
            )}
            {immersive && <FormBand cueKey={shownCue} code={language.code} paused={engine.camera === "starting" ? "band_starting" : restEndsAt !== null ? "band_rest" : null} />}
            {/* Above the picture, never over it: the whole figure has to be seen. */}
            {!immersive && (
              <div className="flex min-h-11 items-center gap-3 px-3 py-1.5 text-[13px] text-stage-ink">
                <span className="shrink-0 text-stage-ink-2">
                  Demo <span className="figure text-sm text-stage-ink">{isDesk ? `${telemetry.holdSeconds}s` : telemetry.reps}</span>
                </span>
                <span title={status.detail} className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="dot shrink-0" data-tone={status.tone} />
                  <span lang={nativeLang} className="native line-clamp-2">{status.label}</span>
                </span>
                {!smallScreen && <VoiceLanguageSelect value={language.code} onChange={onLanguageChange} />}
                <button
                  type="button"
                  onClick={onToggleRepSound}
                  className="btn btn-stage btn-sm btn-square"
                  aria-pressed={repSound}
                  aria-label="Rep sound"
                  title={repSound ? "Rep sound is on: a short sound plays for each counted rep" : "Rep sound is off"}
                >
                  {repSound ? <Volume2 /> : <VolumeX />}
                </button>
              </div>
            )}
            <video key="video" ref={engine.videoRef} className="hidden" playsInline muted />
            <div key="picture" className={immersive ? "live-picture" : "relative aspect-video w-full"}>
              {/* The whole picture is shown, never cropped, so the user can see whether they are in the frame. */}
              <canvas ref={engine.canvasRef} width={640} height={360} className="h-full w-full object-contain" />
              {!smallScreen && engine.cameraError && (
                <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-stage p-6 text-center text-stage-ink">
                  <CameraOff className="size-10 text-stage-warn" />
                  <p className="max-w-md text-lg leading-7">{cameraErrorText}</p>
                  <button type="button" onClick={onStartCamera} className="btn btn-live btn-lg">
                    {word("try_again")}
                  </button>
                </div>
              )}
            </div>
            {immersive && (
              <LivePanel
                code={language.code}
                starting={engine.camera === "starting"}
                figure={
                  restEndsAt !== null ? (
                    <LiveFigure label={word("band_rest")} value={<RestCountdown key={restEndsAt} endsAt={restEndsAt} onEnd={endRest} />} />
                  ) : (
                    <LiveFigure label={word(isDesk ? "seconds_held" : "reps")} value={liveCount} goal={target > 0 ? String(target) : undefined} percent={isDesk && target > 0 ? (liveCount / target) * 100 : undefined} />
                  )
                }
                notice={coach.notice && coach.notice.kind !== "error" ? coach.notice.text : null}
                tone={status.tone === "stage-bad" ? "stage-warn" : status.tone}
                status={status.label}
                statusLang={nativeLang}
                cue={liveTip}
                cueLang={nativeLang}
                onReplay={() => void coach.replayCue()}
                messages={
                  <>
                    {advisory && (
                      <p className="live-tip text-base text-stage-ink-2">
                        <Info aria-hidden="true" />
                        <span lang={advisory.lang} className="native">{advisory.text}</span>
                      </p>
                    )}
                    {micError && <p role="alert" className="text-base text-stage-ink-2">{micError}</p>}
                    {unheard && liveTip !== null && <p role="alert" className="text-base font-medium text-stage-ink">Tap the play button to hear the voice</p>}
                    {screenCredit && <p className="live-credit text-sm text-stage-ink-2">{screenCredit}</p>}
                    {setMessages}
                    {unsavedNotice}
                  </>
                }
                resting={restEndsAt !== null}
                onSkipRest={() => setRestEndsAt(null)}
                saving={coach.busy.saving}
                onSave={() => void handleSaveSet()}
                onReset={resetCount}
                checking={coach.busy.evaluating}
                onCheckForm={checkForm}
                callsLeft={aiCallsLeft}
                recording={recording}
                transcribing={coach.busy.voice}
                onMic={() => void toggleVoiceCommand()}
                onDiscardRecording={discardRecording}
                leaving={confirmLeave && !nothingToSave ? { ask: isDesk ? "ask_save_hold" : liveCount === 1 ? "ask_save_one" : "ask_save_reps", n: liveCount } : null}
                onSaveAndLeave={() => void saveAndStop()}
                onLeave={engine.stopCamera}
                onStay={() => setConfirmLeave(false)}
                onStop={stopRequested}
              />
            )}
            {/* Spoken cue, from tablets up. On a phone it is a card below. */}
            {!immersive && (
            <div className="m-2 hidden items-center justify-between gap-3 rounded-lg border border-stage-line bg-stage-raised px-3 py-2 sm:flex">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-stage-ink-2">
                  <Volume2 />
                  <span>
                    Voice cue · <span lang={nativeLang}>{language.nativeName}</span>
                    {cueCredit && <span> · {cueCredit}</span>}
                  </span>
                </div>
                {unheard && <p className="mt-1 text-sm font-medium text-stage-ink">Tap Replay to hear the voice</p>}
                <p
                  lang={coach.voiceCue?.text ? nativeLang : undefined}
                  className="native mt-1 line-clamp-2 text-sm text-stage-ink"
                >
                  {cueText}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void coach.replayCue()}
                disabled={!coach.voiceCue}
                className="btn btn-stage btn-sm"
              >
                <Play />
                Replay
              </button>
            </div>
            )}
          </div>

          {smallScreen && !immersive && startCard}
          {smallScreen && <DailyTargetBar user={user} sessions={coach.sessions} code={language.code} />}
          {smallScreen && coach.voiceCue && (
          <div className="card flex items-center justify-between gap-3 px-4 py-3 sm:hidden">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-ink-3">
                <Volume2 className="size-3.5" />
                <span>
                  Voice cue · <span lang={nativeLang}>{language.nativeName}</span>
                  {cueCredit && <span> · {cueCredit}</span>}
                </span>
              </div>
              {unheard && <p className="mt-1 text-sm font-medium text-ink">Tap Replay to hear the voice</p>}
              <p lang={coach.voiceCue?.text ? nativeLang : undefined} className="native mt-1 text-sm text-ink">
                {cueText}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void coach.replayCue()}
              disabled={!coach.voiceCue}
              className="btn btn-secondary btn-sm shrink-0"
            >
              <Play />
              Replay
            </button>
          </div>
          )}

          {advisory && (
            <p className="card flex items-start gap-2 px-4 py-3 text-[13px] text-ink">
              <span className="dot mt-1.5" data-tone="warn" />
              <span lang={advisory.lang} className="native">{advisory.text}</span>
            </p>
          )}

          {!immersive && restEndsAt !== null && (
            <RestTimer
              key={restEndsAt}
              endsAt={restEndsAt}
              onEnd={endRest}
              onSkip={() => setRestEndsAt(null)}
            />
          )}
          {!immersive && setMessages}
          {!immersive && unsavedNotice}

          {!smallScreen && formActions}
          {!smallScreen && (
            <details open={prefsOpen} onToggle={(e) => setPrefsOpen(e.currentTarget.open)} className="card px-4 py-3">
              <summary className="-my-1 cursor-pointer py-2 text-sm font-medium text-ink">
                Rest timer and auto-save
                {prefsSummary.length > 0 && <span className="font-normal text-ink-2"> · {prefsSummary.join(" · ")}</span>}
              </summary>
              <div className="mt-3">{restChoice}</div>
            </details>
          )}
        </div>

        {!smallScreen && (
          <div className="space-y-4">
            {startCard}
            {talkCard}
            {planCard}
          </div>
        )}
      </div>

      {smallScreen ? (
        <>
          {/* Speaking to the spotter is the app's main Sarvam feature, so it stays in view on phones too. */}
          {talkCard}
          <details open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="card px-4">
            <summary className="cursor-pointer py-3 text-base font-medium text-ink">
              {word("more")}
              <span className="block text-[13px] font-normal text-ink-2">
                {word("more_about")}
              </span>
            </summary>
            <div className="space-y-4 pb-4">
              {planCard}
              {formActions}
              {restChoice}
              {outdoorCheck}
              <TodayPanel sessions={coach.sessions} scans={coach.scans} onOpenScan={onOpenScan} />
            </div>
          </details>
          <p className="text-xs text-ink-3">
            Voice cues in <span lang={nativeLang}>{language.nativeName}</span> · Sarvam AI
          </p>
        </>
      ) : (
        <>
          <DailyTargetBar user={user} sessions={coach.sessions} code={language.code} />
          <TodayPanel sessions={coach.sessions} scans={coach.scans} onOpenScan={onOpenScan} />
          {outdoorCheck}
        </>
      )}
    </div>
  );
}
