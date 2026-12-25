"use client";

import React, { useEffect, useRef, useState } from "react";
import { Camera, Mic, Play, RefreshCw, Square, Volume2 } from "lucide-react";
import type { UseCoachResult } from "@/hooks/useCoach";
import type { UsePoseEngineResult } from "@/hooks/usePoseEngine";
import { langTag, lowerList, sentenceCase } from "@/lib/format";
import type { IndianLanguage } from "@/lib/languages";
import { EXERCISES, type ExerciseName } from "@/lib/pose/rules";
import type { UserProfile } from "@/lib/types";

interface SpotterWorkspaceProps {
  user: UserProfile;
  language: IndianLanguage;
  exercise: ExerciseName;
  onExerciseChange: (ex: ExerciseName) => void;
  engine: UsePoseEngineResult;
  coach: UseCoachResult;
  onCheckForm: () => void;
}

export default function SpotterWorkspace({
  user,
  language,
  exercise,
  onExerciseChange,
  engine,
  coach,
  onCheckForm,
}: SpotterWorkspaceProps) {
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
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

  const status = !telemetry.tracked
    ? { tone: "stage-idle", label: "Step into the frame" }
    : telemetry.status === "alert"
    ? { tone: "stage-bad", label: telemetry.formHint || "Stop and adjust" }
    : telemetry.status === "drift"
    ? { tone: "stage-warn", label: telemetry.formHint || "Adjust alignment" }
    : { tone: "stage-ok", label: "Form looks steady" };

  const metrics = [
    { label: telemetry.primaryMetricLabel, value: telemetry.primaryMetricValue },
    { label: telemetry.secondaryMetricLabel, value: telemetry.secondaryMetricValue },
  ].filter((m): m is { label: string; value: number } => Boolean(m.label) && m.value !== null);

  const toggleVoiceCommand = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) void coach.sendVoiceCommand(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setMicError("Mic access is off. Try an example below or allow microphone access in your browser.");
    }
  };

  const handleSimulateDrift = () => {
    engine.setDemoScenario("drift");
    setTimeout(() => {
      void coach.evaluateForm({ pose: engine.getSnapshot(), autoSpeak: true });
    }, 120);
  };

  const handleSimulateAligned = () => {
    engine.setDemoScenario("good");
    setTimeout(() => {
      void coach.evaluateForm({ pose: engine.getSnapshot(), autoSpeak: true });
    }, 120);
  };

  const context = [
    `Cues in ${language.name}`,
    user.injuryFlags.length > 0 ? `Focus area: ${lowerList(user.injuryFlags)}` : null,
    user.activePhysioNote ? "Physio note active" : null,
  ].filter(Boolean);

  const replyAlreadyInLang =
    coach.coach?.mode === "live" && coach.coach.languageCode === language.code;

  const cueText =
    coach.voiceCue?.text ||
    (telemetry.tracked && telemetry.formHint
      ? telemetry.formHint
      : `Tap Check form or speak in ${language.name} for a cue`);

  return (
    <div className="space-y-6">
      {/* Title names the context: the exercise being spotted */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <h1 className="page-title">{sentenceCase(exercise)}</h1>
          <p className="page-sub">
            {context.join(" · ")}
            {context.length === 1 && ". Prop your phone against your water bottle and step back"}
          </p>
        </div>

        <div className="seg grid w-full grid-cols-2 sm:inline-flex sm:w-auto" role="group" aria-label="Exercise">
          {EXERCISES.map((ex) => (
            <button key={ex} type="button" aria-pressed={ex === exercise} onClick={() => onExerciseChange(ex)}>
              {sentenceCase(ex)}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-12">
        {/* The stage: the one rich moment on this screen */}
        <div className="space-y-4 xl:col-span-8">
          <div className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl bg-stage">
            <video ref={engine.videoRef} className="hidden" playsInline muted />
            <canvas ref={engine.canvasRef} width={640} height={360} className="h-full w-full object-contain" />

            <div className="pointer-events-none absolute left-3 right-3 top-3 flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-stretch gap-2">
                <div className="flex h-8 items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 text-[13px] text-stage-ink-2">
                  <span>{engine.source === "demo" ? "Demo · sample reps" : "Live camera"}</span>
                  <span className="figure text-sm text-stage-ink">
                    {isDesk ? `${telemetry.holdSeconds}s` : telemetry.reps}
                  </span>
                </div>

                <div className="flex min-h-8 items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 py-1 text-[13px] text-stage-ink">
                  <span className="dot" data-tone={status.tone} />
                  <span className="max-w-48 sm:max-w-80">{status.label}</span>
                </div>
              </div>

              <div className="pointer-events-auto flex items-center gap-2">
                {engine.camera === "on" && (
                  <button
                    type="button"
                    onClick={() => void engine.toggleFacing()}
                    className="btn btn-stage btn-sm btn-square"
                    title="Flip front and rear camera"
                    aria-label="Flip camera"
                  >
                    <RefreshCw />
                  </button>
                )}
                {engine.camera === "off" ? (
                  <button type="button" onClick={() => void engine.startCamera()} className="btn btn-stage btn-sm">
                    <Camera />
                    <span>Start camera</span>
                  </button>
                ) : (
                  <button type="button" onClick={engine.stopCamera} className="btn btn-stage btn-sm">
                    {engine.camera === "starting" ? "Starting camera" : "Stop camera"}
                  </button>
                )}
              </div>
            </div>

            {/* Spoken cue */}
            <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-3 rounded-lg border border-stage-line bg-stage-raised px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-stage-ink-2">
                  <Volume2 />
                  <span>
                    Voice cue · <span lang={nativeLang}>{language.nativeName}</span>
                  </span>
                  {coach.voiceCue?.latencyMs !== null && coach.voiceCue?.latencyMs !== undefined && (
                    <span className="figure font-normal">{coach.voiceCue.latencyMs} ms</span>
                  )}
                </div>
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
          </div>

          {engine.cameraError && (
            <div role="alert" className="card flex items-start gap-2 px-4 py-3 text-[13px] text-ink">
              <span className="dot mt-1.5" data-tone="warn" />
              <span>{engine.cameraError}</span>
            </div>
          )}

          {/* Degree readouts and stage actions */}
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
                  <button
                    type="button"
                    onClick={handleSimulateDrift}
                    disabled={coach.busy.evaluating}
                    className="btn btn-secondary"
                  >
                    See a correction
                  </button>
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
              <button type="button" onClick={onCheckForm} disabled={coach.busy.evaluating} className="btn btn-primary">
                {coach.busy.evaluating
                  ? "Checking"
                  : engine.source === "demo"
                  ? "Try a sample form check"
                  : "Check form"}
              </button>
            </div>
          </div>
        </div>

        {/* Coaching rail */}
        <div className="space-y-4 xl:col-span-4">
          <section className="card space-y-4 p-5">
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
                  {recording ? "Listening, tap to send" : coach.busy.voice ? "Transcribing" : "Speak to your spotter"}
                </h2>
                <p className="text-[13px] text-ink-2">
                  Say where it hurts or ask for an easier swap, in {language.name} or Hinglish
                </p>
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
                onClick={() =>
                  void coach.quickCoachPrompt(
                    `I just finished 3 sets of ${exercise}. Give me a quick recovery cue and Indian protein meal matching my diet.`
                  )
                }
                disabled={coach.busy.evaluating}
                className="btn btn-secondary h-auto w-full justify-start whitespace-normal px-3 py-2 text-left text-[13px] font-normal"
              >
                &ldquo;Finished 3 sets, suggest a joint-safe recovery meal&rdquo;
              </button>
            </div>
          </section>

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
                  "Working"
                ) : replyAlreadyInLang ? (
                  <span>Play reply</span>
                ) : (
                  <span>
                    Translate and play in <span lang={nativeLang}>{language.nativeName}</span>
                  </span>
                )}
              </button>
            </div>

            {coach.coach ? (
              <>
                <p lang={coach.translation?.text ? nativeLang : undefined} className="native text-sm text-ink">
                  {coach.translation?.text || coach.coach.reply}
                </p>

                <dl className="divide-y divide-line border-y border-line text-[13px]">
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-ink-2">Active exercise</dt>
                    <dd className="text-right font-medium text-ink">{coach.coach.swappedExercise || exercise}</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="shrink-0 text-ink-2">Recovery fuel</dt>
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

            {engine.source === "live" ? (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void coach.saveSession()}
                  disabled={coach.busy.saving}
                  className="btn btn-secondary btn-lg flex-1"
                >
                  {coach.busy.saving ? "Saving set" : "Save set"}
                </button>
                <button
                  type="button"
                  onClick={engine.resetCounter}
                  className="btn btn-ghost btn-lg"
                  title="Reset rep counter"
                >
                  Reset count
                </button>
              </div>
            ) : (
              <p className="text-xs text-ink-3">
                Sample reps are not saved. Choose Start camera to record and save your own set.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
