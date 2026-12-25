"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  Camera,
  Mic,
  MicOff,
  Play,
  Volume2,
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Sparkles,
  RotateCcw,
} from "lucide-react";
import { IndianLanguage } from "@/lib/languages";

export interface PoseTelemetry {
  exercise: string;
  kneeAngle: number;
  backAngle: number;
  shoulderSymmetry: number;
  reps: number;
  formStatus: "good" | "drift" | "alert";
}

interface PoseStageProps {
  language: IndianLanguage;
  exercise: string;
  onExerciseChange: (ex: string) => void;
  telemetry: PoseTelemetry;
  onTelemetryChange: (next: PoseTelemetry) => void;
  onTriggerFormCheck: (override?: Partial<PoseTelemetry>, autoSpeak?: boolean) => void;
  onVoiceCommand: (audioBlob: Blob) => void;
  onQuickVoicePhrase: (phrase: string) => void;
  onDictateLog: (audioBlob: Blob) => void;
  lastVoiceCue: string;
  lastTtsLatency: number | null;
  onReplayCue: () => void;
  isBusyVoice: boolean;
  isBusyDictate: boolean;
  dictatedLogs: string[];
}

const EXERCISES = ["Squat", "Pushup", "Surya Namaskar", "Desk Posture"];

function angleDeg(a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) {
  const ab = { x: a.x - b.x, y: a.y - b.y };
  const cb = { x: c.x - b.x, y: c.y - b.y };
  const dot = ab.x * cb.x + ab.y * cb.y;
  const mag = Math.hypot(ab.x, ab.y) * Math.hypot(cb.x, cb.y);
  if (!mag) return 90;
  return Math.round((Math.acos(Math.min(1, Math.max(-1, dot / mag))) * 180) / Math.PI);
}

export default function PoseStage({
  language,
  exercise,
  onExerciseChange,
  telemetry,
  onTelemetryChange,
  onTriggerFormCheck,
  onVoiceCommand,
  onQuickVoicePhrase,
  onDictateLog,
  lastVoiceCue,
  lastTtsLatency,
  onReplayCue,
  isBusyVoice,
  isBusyDictate,
  dictatedLogs,
}: PoseStageProps) {
  const [cameraMode, setCameraMode] = useState<"demo" | "live">("demo");
  const [cameraStatus, setCameraStatus] = useState<string>("Interactive Biomechanics Simulator Active");
  const [demoPhase, setDemoPhase] = useState<"good" | "drift">("good");
  const [isRecordingCmd, setIsRecordingCmd] = useState(false);
  const [isRecordingDictate, setIsRecordingDictate] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const repDownRef = useRef(false);
  const repsRef = useRef(telemetry.reps);
  const lastPrismAutoFireRef = useRef<number>(0);

  repsRef.current = telemetry.reps;

  // Animated Demo Pose Skeleton (lets any judge test live biomechanics even without webcam)
  useEffect(() => {
    if (cameraMode !== "demo") return;
    let frame = 0;
    let animId = 0;

    const renderDemo = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      frame += 0.035;
      const depth = (Math.sin(frame) + 1) / 2; // 0..1 squat cycle
      const isDrift = demoPhase === "drift";

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Background subtle biomechanical grid
      ctx.fillStyle = "#0b1120";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.08)";
      ctx.lineWidth = 1;
      for (let x = 0; x < canvas.width; x += 36) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, canvas.height);
        ctx.stroke();
      }
      for (let y = 0; y < canvas.height; y += 36) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(canvas.width, y);
        ctx.stroke();
      }

      // Compute stylized biomechanical skeleton coordinates
      const cx = canvas.width * 0.5;
      const hipDrop = exercise === "Desk Posture" ? 12 : depth * 66;
      const forwardLean = isDrift ? 34 : 10;

      const ankle = { x: cx - 10, y: 318 };
      const knee = {
        x: cx + (isDrift ? 58 : 28) * (0.4 + depth * 0.6),
        y: 248 + hipDrop * 0.2,
      };
      const hip = { x: cx - 36 + forwardLean * 0.3, y: 186 + hipDrop };
      const shoulder = {
        x: hip.x + (isDrift ? 58 : 22),
        y: hip.y - (isDrift ? 72 : 92),
      };
      const head = { x: shoulder.x + (isDrift ? 18 : 6), y: shoulder.y - 34 };
      const wrist = { x: shoulder.x + 82, y: shoulder.y + 10 };

      const boneColor = isDrift ? "#fb923c" : "#34d399";
      const glowColor = isDrift ? "rgba(251, 146, 60, 0.45)" : "rgba(52, 211, 153, 0.45)";

      ctx.save();
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 14;
      ctx.strokeStyle = boneColor;
      ctx.lineWidth = 5;
      ctx.lineCap = "round";

      const drawBone = (p1: { x: number; y: number }, p2: { x: number; y: number }) => {
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
      };

      drawBone(ankle, knee);
      drawBone(knee, hip);
      drawBone(hip, shoulder);
      drawBone(shoulder, wrist);

      // Head circle
      ctx.beginPath();
      ctx.arc(head.x, head.y, 18, 0, Math.PI * 2);
      ctx.stroke();

      // Joint nodes
      [ankle, knee, hip, shoulder, wrist].forEach((pt, idx) => {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, idx === 1 && isDrift ? 8 : 6, 0, Math.PI * 2);
        ctx.fillStyle = idx === 1 && isDrift ? "#ef4444" : "#ffffff";
        ctx.fill();
      });
      ctx.restore();

      // Angle callouts on canvas
      const liveKnee = isDrift ? Math.round(62 + (1 - depth) * 18) : Math.round(88 + (1 - depth) * 38);
      const liveBack = isDrift ? Math.round(51 + (1 - depth) * 6) : Math.round(74 + (1 - depth) * 8);

      ctx.font = "bold 13px ui-monospace, SFMono-Regular, monospace";
      ctx.fillStyle = isDrift ? "#fdba74" : "#86efac";
      ctx.fillText(`KNEE ${liveKnee}°`, knee.x + 16, knee.y + 4);
      ctx.fillText(`TORSO ${liveBack}°`, shoulder.x - 102, shoulder.y + 10);

      // Ground plane line
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(60, 326);
      ctx.lineTo(canvas.width - 60, 326);
      ctx.stroke();

      animId = requestAnimationFrame(renderDemo);
    };

    animId = requestAnimationFrame(renderDemo);
    return () => cancelAnimationFrame(animId);
  }, [cameraMode, demoPhase, exercise]);

  // Live MediaPipe Webcam Pose Landmarker
  const startLiveCamera = useCallback(async () => {
    setCameraMode("live");
    setCameraStatus("Loading MediaPipe Pose Landmarker (client-side WASM)...");

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360, facingMode: "user" },
        audio: false,
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm"
      );
      const poseLandmarker = await vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numPoses: 1,
      });

      setCameraStatus("Live Webcam Pose Tracking Active (0 Sarvam credits used for joints)");

      let lastVideoTime = -1;
      const detectLoop = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) {
          rafRef.current = requestAnimationFrame(detectLoop);
          return;
        }

        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.save();
          ctx.scale(-1, 1);
          ctx.drawImage(video, -canvas.width, 0, canvas.width, canvas.height);
          ctx.restore();

          if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            const res = poseLandmarker.detectForVideo(video, performance.now());
            const lm = res.landmarks?.[0];
            if (lm && lm.length >= 29) {
              // Key joints: 11/12 shoulders, 23/24 hips, 25/26 knees, 27/28 ankles
              const lShoulder = lm[11];
              const rShoulder = lm[12];
              const lHip = lm[23];
              const lKnee = lm[25];
              const lAnkle = lm[27];

              const kneeA = angleDeg(lHip, lKnee, lAnkle);
              const backA = angleDeg(lShoulder, lHip, { x: lHip.x, y: lHip.y - 0.3 });
              const sym = Math.max(50, Math.round(100 - Math.abs(lShoulder.y - rShoulder.y) * 260));

              const drift = kneeA < 68 || backA > 42 || sym < 82;
              const status: "good" | "drift" = drift ? "drift" : "good";

              // Simple rep detection
              if (kneeA < 105) repDownRef.current = true;
              if (repDownRef.current && kneeA > 155) {
                repDownRef.current = false;
                repsRef.current += 1;
              }

              // Draw key skeleton points mirrored
              const pairs = [
                [11, 12],
                [11, 23],
                [12, 24],
                [23, 24],
                [23, 25],
                [25, 27],
                [24, 26],
                [26, 28],
                [11, 13],
                [13, 15],
                [12, 14],
                [14, 16],
              ];
              ctx.strokeStyle = drift ? "#fb923c" : "#34d399";
              ctx.lineWidth = 4;
              pairs.forEach(([i, j]) => {
                const p1 = lm[i];
                const p2 = lm[j];
                if (p1 && p2) {
                  ctx.beginPath();
                  ctx.moveTo((1 - p1.x) * canvas.width, p1.y * canvas.height);
                  ctx.lineTo((1 - p2.x) * canvas.width, p2.y * canvas.height);
                  ctx.stroke();
                }
              });

              const nextTel: PoseTelemetry = {
                exercise,
                kneeAngle: kneeA,
                backAngle: Math.max(40, 90 - backA),
                shoulderSymmetry: sym,
                reps: repsRef.current,
                formStatus: status,
              };
              onTelemetryChange(nextTel);

              // Auto-fire Sarvam Prism + Bulbul cue at most once every 7 seconds on drift to protect credits
              const now = Date.now();
              if (drift && now - lastPrismAutoFireRef.current > 7000) {
                lastPrismAutoFireRef.current = now;
                onTriggerFormCheck(nextTel, true);
              }
            }
          }
        }

        rafRef.current = requestAnimationFrame(detectLoop);
      };

      rafRef.current = requestAnimationFrame(detectLoop);
    } catch (err) {
      setCameraMode("demo");
      setCameraStatus(
        `Camera unavailable (${err instanceof Error ? err.message : "permission denied"}) — using Demo Pose Simulator`
      );
    }
  }, [exercise, onTelemetryChange, onTriggerFormCheck]);

  const stopLiveCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraMode("demo");
    setCameraStatus("Interactive Biomechanics Simulator Active");
  }, []);

  useEffect(() => {
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Audio recording helper for Saaras v4 (Voice Command) and Sarvam Dictate (Recovery Log)
  const toggleRecord = async (target: "command" | "dictate") => {
    const isCurrentlyRecording = target === "command" ? isRecordingCmd : isRecordingDictate;

    if (isCurrentlyRecording) {
      mediaRecorderRef.current?.stop();
      if (target === "command") setIsRecordingCmd(false);
      else setIsRecordingDictate(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        if (target === "command") onVoiceCommand(blob);
        else onDictateLog(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      if (target === "command") setIsRecordingCmd(true);
      else setIsRecordingDictate(true);
    } catch {
      // Fallback if mic unavailable
      if (target === "command") {
        onQuickVoicePhrase(language.sampleVoiceCommand);
      }
    }
  };

  const simulateDrift = () => {
    setDemoPhase("drift");
    const next: PoseTelemetry = {
      exercise,
      kneeAngle: 64,
      backAngle: 52,
      shoulderSymmetry: 81,
      reps: telemetry.reps,
      formStatus: "drift",
    };
    onTelemetryChange(next);
    onTriggerFormCheck(next, true);
  };

  const simulateGoodRep = () => {
    setDemoPhase("good");
    const next: PoseTelemetry = {
      exercise,
      kneeAngle: 92,
      backAngle: 78,
      shoulderSymmetry: 96,
      reps: telemetry.reps + 1,
      formStatus: "good",
    };
    onTelemetryChange(next);
    onTriggerFormCheck(next, true);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Main Biomechanics Stage Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950/90 overflow-hidden shadow-2xl">
        {/* Stage Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800 bg-slate-900/70">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-orange-400" />
            <span className="text-sm font-semibold text-white">Live Pose Biomechanics Stage</span>
            <span className="text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
              {cameraMode === "live" ? "Webcam MediaPipe" : "Demo Simulator"}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {EXERCISES.map((ex) => (
              <button
                key={ex}
                onClick={() => onExerciseChange(ex)}
                className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                  exercise === ex
                    ? "bg-orange-500 text-white shadow"
                    : "bg-slate-800/80 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {ex}
              </button>
            ))}
          </div>
        </div>

        {/* Video + Skeleton Canvas */}
        <div className="relative bg-[#0b1120] aspect-[16/9] w-full flex items-center justify-center">
          <video ref={videoRef} className="hidden" playsInline muted />
          <canvas ref={canvasRef} width={640} height={360} className="w-full h-full object-cover" />

          {/* Top-Left Telemetry Overlay */}
          <div className="absolute top-3 left-3 flex flex-wrap gap-2">
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-700/80 backdrop-blur text-xs font-mono">
              <span className="text-slate-400">KNEE </span>
              <span className={telemetry.kneeAngle < 70 ? "text-orange-400 font-bold" : "text-emerald-400 font-bold"}>
                {telemetry.kneeAngle}°
              </span>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-700/80 backdrop-blur text-xs font-mono">
              <span className="text-slate-400">BACK </span>
              <span className={telemetry.backAngle < 60 ? "text-orange-400 font-bold" : "text-emerald-400 font-bold"}>
                {telemetry.backAngle}°
              </span>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-slate-950/85 border border-slate-700/80 backdrop-blur text-xs font-mono">
              <span className="text-slate-400">REPS </span>
              <span className="text-sky-400 font-bold">{telemetry.reps}</span>
            </div>
          </div>

          {/* Top-Right Camera Mode Switch */}
          <div className="absolute top-3 right-3 flex items-center gap-1.5">
            {cameraMode === "demo" ? (
              <button
                onClick={startLiveCamera}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold shadow-lg transition"
              >
                <Camera className="w-3.5 h-3.5" />
                Enable Live Webcam
              </button>
            ) : (
              <button
                onClick={stopLiveCamera}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold border border-slate-600 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Switch to Demo Pose
              </button>
            )}
          </div>

          {/* Bottom Floating Bulbul v4 Flash Voice Cue Overlay */}
          <div className="absolute bottom-3 left-3 right-3 rounded-xl bg-slate-950/90 border border-orange-500/40 backdrop-blur px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-orange-400">
                <Volume2 className="w-3.5 h-3.5" />
                <span>Bulbul v4 Flash Voice Cue ({language.nativeName})</span>
                {lastTtsLatency !== null && (
                  <span className="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-300 font-mono">
                    {lastTtsLatency}ms
                  </span>
                )}
              </div>
              <p className="text-sm font-medium text-white truncate mt-0.5">
                {lastVoiceCue || language.sampleSquatCue}
              </p>
            </div>
            <button
              onClick={onReplayCue}
              className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-orange-500/20 hover:bg-orange-500/30 border border-orange-500/40 text-orange-200 text-xs font-semibold transition"
            >
              <Play className="w-3.5 h-3.5" />
              Speak
            </button>
          </div>
        </div>

        {/* Demo Controls Bar (Instant Judge Testing) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/80 border-t border-slate-800">
          <span className="text-xs text-slate-400">{cameraStatus}</span>
          <div className="flex items-center gap-2">
            <button
              onClick={simulateDrift}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500/15 hover:bg-orange-500/25 border border-orange-500/40 text-orange-300 text-xs font-semibold transition"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Trigger Form Drift → Prism + Bulbul
            </button>
            <button
              onClick={simulateGoodRep}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-semibold transition"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Log Clean Rep (+1)
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Dual Voice Controls: Saaras v4 (Hands-Free Command) + Sarvam Dictate (Clean Recovery Log) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Saaras v4 Hands-Free Voice Command */}
        <div className="rounded-2xl border border-orange-500/30 bg-slate-900/70 p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-400">
                <Mic className="w-3.5 h-3.5" />
                Saaras v4 • Codemix Voice Command
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Speak mid-set in Hinglish/Tanglish/any Indian language to swap exercises or report joint pain.
              </p>
            </div>
            <button
              onClick={() => toggleRecord("command")}
              disabled={isBusyVoice}
              className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center transition ${
                isRecordingCmd
                  ? "bg-red-500 text-white animate-mic-pulse"
                  : "bg-orange-500 hover:bg-orange-400 text-white shadow-lg"
              }`}
              title="Record voice command with Saaras v4"
            >
              {isRecordingCmd ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            <button
              onClick={() => onQuickVoicePhrase(language.sampleVoiceCommand)}
              disabled={isBusyVoice}
              className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition flex items-center gap-1.5"
            >
              <Sparkles className="w-3 h-3 text-orange-400 shrink-0" />
              <span className="truncate max-w-[260px]">&ldquo;{language.sampleVoiceCommand}&rdquo;</span>
            </button>
          </div>
        </div>

        {/* Sarvam Dictate Clean Workout & Meal Journal */}
        <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/70 p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
                <FileAudio className="w-3.5 h-3.5" />
                Sarvam Dictate • Recovery &amp; Khana Log
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Ramble your sets, soreness, or ghar-ka-khana — Dictate strips fillers into a clean log.
              </p>
            </div>
            <button
              onClick={() => toggleRecord("dictate")}
              disabled={isBusyDictate}
              className={`shrink-0 w-11 h-11 rounded-full flex items-center justify-center transition ${
                isRecordingDictate
                  ? "bg-red-500 text-white animate-mic-pulse"
                  : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg"
              }`}
              title="Dictate clean workout/meal note"
            >
              {isRecordingDictate ? <MicOff className="w-5 h-5" /> : <FileAudio className="w-5 h-5" />}
            </button>
          </div>

          <div className="text-[11px] text-slate-300 bg-slate-950/70 border border-slate-800 rounded-lg px-2.5 py-2 max-h-16 overflow-y-auto">
            {isBusyDictate
              ? "Cleaning speech with Sarvam Dictate..."
              : dictatedLogs.length > 0
              ? dictatedLogs[0]
              : "Tap green mic to dictate (e.g. '3 sets squat done, lunch mein 2 roti aur paneer khaya')."}
          </div>
        </div>
      </div>
    </div>
  );
}
