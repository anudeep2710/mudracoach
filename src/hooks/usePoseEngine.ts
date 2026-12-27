"use client";

// One pose engine for both the live camera and the guided demo.
//
// v1 bugs this fixes:
// - `exercise` / `injuryFlags` were captured once by the detect loop (stale closure): now read from refs each frame.
// - The MediaPipe landmarker was never released: `close()` now runs on stop, on unmount and on a cancelled start.
// - React state was set on every video frame: telemetry is now published at ~5 Hz.
// - Only the front camera was supported: `facingMode` can be toggled between "user" and "environment".
// - The demo drew hard-coded angles unrelated to the telemetry: the demo now feeds synthetic landmarks through
//   the same metrics -> rules -> rep counter pipeline as the camera, and everything is drawn from that result.

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { computePoseMetrics, type PoseLandmark } from "@/lib/pose/angles";
import { demoLandmarks, type DemoScenario } from "@/lib/pose/demo";
import { createDriftState, stepDrift, type DriftState } from "@/lib/pose/drift";
import { drawAngleOverlay, drawBackdrop, drawSilhouette, drawSkeleton, type DrawOptions } from "@/lib/pose/draw";
import { createRepCounter, restartCount, updateRepCounter, type RepCounterState } from "@/lib/pose/repCounter";
import { evaluatePose, type ExerciseName } from "@/lib/pose/rules";
import { buildTelemetry, initialTelemetry, type PoseSource, type PoseTelemetry } from "@/lib/pose/telemetry";

export type FacingMode = "user" | "environment";
export type CameraState = "off" | "starting" | "on";

/** Must match the installed @mediapipe/tasks-vision version (pinned in package.json). */
const MEDIAPIPE_VERSION = "0.10.35";
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task";

const DEMO_WIDTH = 640;
const DEMO_HEIGHT = 360;
/** React telemetry updates: about 5 per second. */
const TELEMETRY_INTERVAL_MS = 200;
/**
 * Default gap between automatic drift callbacks. The automatic correction is spoken by the browser's own
 * voice and makes no Sarvam call (see handleSustainedDrift in app/page.tsx), so the gap only has to be
 * long enough for one short sentence to finish and for the user to act on it.
 */
export const DEFAULT_DRIFT_COOLDOWN_MS = 8_000;

/** The slice of MediaPipe's PoseLandmarker this hook uses. */
interface Landmarker {
  detectForVideo(video: HTMLVideoElement, timestampMs: number): { landmarks?: PoseLandmark[][] };
  close(): void;
}

export interface UsePoseEngineOptions {
  exercise: ExerciseName;
  /** The signed-in user's injury flags (e.g. "Right Knee", "Lower Back"). Tightens thresholds live. */
  injuryFlags: readonly string[];
  /** Called (live camera only) when a form problem has been sustained, at most once per cooldown. */
  onSustainedDrift?: (telemetry: PoseTelemetry) => void;
  driftCooldownMs?: number;
  /** Called (live camera only) on the very frame a rep is counted, with the new count. */
  onRep?: (reps: number) => void;
  /** Called (live camera only) when form is good again after a correction was triggered. */
  onRecovered?: () => void;
}

export interface UsePoseEngineResult {
  canvasRef: RefObject<HTMLCanvasElement | null>;
  videoRef: RefObject<HTMLVideoElement | null>;
  /** Published at ~5 Hz. Drawn frames use the same underlying state at full frame rate. */
  telemetry: PoseTelemetry;
  source: PoseSource;
  camera: CameraState;
  facingMode: FacingMode;
  cameraError: string | null;
  demoScenario: DemoScenario;
  setDemoScenario: (scenario: DemoScenario) => void;
  startCamera: (facing?: FacingMode) => Promise<void>;
  stopCamera: () => void;
  toggleFacing: () => Promise<void>;
  /** Sets reps and hold time back to zero. */
  resetCounter: () => void;
  /** The newest telemetry (not throttled), for use at the moment of a button press. */
  getSnapshot: () => PoseTelemetry;
}

function cameraErrorMessage(err: unknown): string {
  const name = err instanceof Error ? err.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "Camera permission was denied. Allow camera access and try again.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "No matching camera was found on this device.";
  if (name === "NotReadableError") return "The camera is in use by another app.";
  return "The camera or pose model could not be started.";
}

export function usePoseEngine(options: UsePoseEngineOptions): UsePoseEngineResult {
  const { exercise, injuryFlags, onSustainedDrift, driftCooldownMs = DEFAULT_DRIFT_COOLDOWN_MS, onRep, onRecovered } = options;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const [telemetry, setTelemetry] = useState<PoseTelemetry>(() => initialTelemetry(exercise, "demo"));
  const [camera, setCamera] = useState<CameraState>("off");
  const [facingMode, setFacingMode] = useState<FacingMode>("user");
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [demoScenario, setDemoScenarioState] = useState<DemoScenario>("good");

  // Everything the frame loops need is read from refs, so the loops never hold stale values.
  const exerciseRef = useRef<ExerciseName>(exercise);
  const injuryRef = useRef<readonly string[]>(injuryFlags);
  const onDriftRef = useRef(onSustainedDrift);
  const cooldownRef = useRef(driftCooldownMs);
  const scenarioRef = useRef<DemoScenario>("good");
  const facingRef = useRef<FacingMode>("user");
  exerciseRef.current = exercise;
  injuryRef.current = injuryFlags;
  onDriftRef.current = onSustainedDrift;
  cooldownRef.current = driftCooldownMs;
  const onRepRef = useRef(onRep);
  onRepRef.current = onRep;
  const onRecoveredRef = useRef(onRecovered);
  onRecoveredRef.current = onRecovered;

  const counterRef = useRef<RepCounterState>(createRepCounter(exercise));
  const latestRef = useRef<PoseTelemetry>(initialTelemetry(exercise, "demo"));
  const lastEmitRef = useRef(0);
  const driftRef = useRef<DriftState>(createDriftState());

  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<Landmarker | null>(null);
  const rafRef = useRef<number | null>(null);
  /** True from the moment the camera loop owns the canvas and the rep counter (set before React re-renders). */
  const liveRef = useRef(false);
  /** Bumped on every start / stop / unmount. An async start that sees a newer token abandons itself. */
  const runTokenRef = useRef(0);

  const resetCounter = useCallback(() => {
    const counter = counterRef.current;
    counterRef.current = counter.exercise === exerciseRef.current ? restartCount(counter) : createRepCounter(exerciseRef.current);
    driftRef.current = { ...driftRef.current, badSinceMs: null };
    lastEmitRef.current = 0; // publish the reset on the next frame
  }, []);

  // A new exercise starts its own count.
  useEffect(() => {
    counterRef.current = createRepCounter(exercise);
    driftRef.current = { ...driftRef.current, badSinceMs: null };
    lastEmitRef.current = 0;
  }, [exercise]);

  /** The single pipeline. Both loops call this and draw from what it returns. */
  const processFrame = useCallback((landmarks: PoseLandmark[] | null, aspect: number, nowMs: number, source: PoseSource) => {
    const currentExercise = exerciseRef.current;
    if (counterRef.current.exercise !== currentExercise) counterRef.current = createRepCounter(currentExercise);

    const metrics = computePoseMetrics(landmarks, aspect);
    const evaluation = evaluatePose(currentExercise, metrics, injuryRef.current);
    const repsBefore = counterRef.current.reps;
    counterRef.current = updateRepCounter(counterRef.current, {
      metrics,
      status: evaluation.status,
      measurable: evaluation.measurable,
      nowMs,
    });

    const next = buildTelemetry(currentExercise, source, metrics, evaluation, counterRef.current);
    latestRef.current = next;

    if (nowMs - lastEmitRef.current >= TELEMETRY_INTERVAL_MS) {
      lastEmitRef.current = nowMs;
      setTelemetry(next);
    }

    // The user's own camera only, never the demo figure: the rep sound and the automatic coaching trigger.
    if (source === "live") {
      if (counterRef.current.reps > repsBefore) onRepRef.current?.(counterRef.current.reps);
      const drift = stepDrift(driftRef.current, {
        measurable: evaluation.measurable,
        bad: evaluation.status !== "good",
        nowMs,
        cooldownMs: cooldownRef.current,
      });
      driftRef.current = drift.state;
      if (drift.fire) onDriftRef.current?.(next);
      // Form is good again (joints visible and no problem): the correction has done its job.
      if (drift.recovered) onRecoveredRef.current?.();
    }

    return { metrics, evaluation };
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
    }
  }, []);

  const releaseLandmarker = useCallback(() => {
    const landmarker = landmarkerRef.current;
    landmarkerRef.current = null;
    if (!landmarker) return;
    try {
      landmarker.close();
    } catch {
      // Already closed.
    }
  }, []);

  const cancelFrame = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  }, []);

  const stopCamera = useCallback(() => {
    runTokenRef.current += 1;
    liveRef.current = false;
    cancelFrame();
    releaseStream();
    releaseLandmarker();
    resetCounter();
    counterRef.current = createRepCounter(exerciseRef.current); // the demo figure stands somewhere else
    setCamera("off");
  }, [cancelFrame, releaseLandmarker, releaseStream, resetCounter]);

  const startCamera = useCallback(
    async (facing?: FacingMode) => {
      const wanted = facing ?? facingRef.current;
      const token = ++runTokenRef.current;
      const cancelled = () => token !== runTokenRef.current;

      liveRef.current = false;
      cancelFrame();
      releaseStream(); // switching cameras: drop the old stream, keep the loaded model
      facingRef.current = wanted;
      setFacingMode(wanted);
      setCameraError(null);
      setCamera("starting");

      try {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          throw new DOMException("Camera API unavailable", "NotFoundError");
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: wanted }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (cancelled()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;

        const video = videoRef.current;
        if (!video) throw new Error("Video element is not mounted");
        video.srcObject = stream;
        await video.play();
        if (cancelled()) return;

        if (!landmarkerRef.current) {
          const vision = await import("@mediapipe/tasks-vision");
          const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
          const create = async (delegate: "GPU" | "CPU"): Promise<Landmarker> => {
            const pose = await vision.PoseLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: MODEL_URL, delegate },
              runningMode: "VIDEO",
              numPoses: 1,
            });
            return {
              detectForVideo: (frame, timestampMs) => pose.detectForVideo(frame, timestampMs),
              close: () => pose.close(),
            };
          };
          let created: Landmarker;
          try {
            created = await create("GPU");
          } catch {
            created = await create("CPU");
          }
          if (cancelled()) {
            created.close(); // started, then stopped before the model finished loading
            return;
          }
          landmarkerRef.current = created;
        }

        liveRef.current = true; // the demo loop stops feeding the counter from this instant
        resetCounter(); // demo reps never carry over into a real session
        counterRef.current = createRepCounter(exerciseRef.current); // nor does the place where the demo figure stands
        driftRef.current = createDriftState();
        setCamera("on");

        let lastVideoTime = -1;
        let lastDetectTs = 0;
        let lastLandmarks: PoseLandmark[] | null = null;
        let lastResult: ReturnType<typeof processFrame> | null = null;

        const detectLoop = () => {
          if (cancelled()) return;
          const canvas = canvasRef.current;
          const landmarker = landmarkerRef.current;
          const ctx = canvas?.getContext("2d") ?? null;

          if (canvas && ctx && landmarker && video.readyState >= 2 && video.videoWidth > 0) {
            if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
            }
            const mirrored = facingRef.current === "user"; // selfie view only; the rear camera is not mirrored
            const draw: DrawOptions = { width: canvas.width, height: canvas.height, mirrored };

            if (video.currentTime !== lastVideoTime) {
              lastVideoTime = video.currentTime;
              const now = performance.now();
              lastDetectTs = Math.max(Math.floor(now), lastDetectTs + 1);
              let detected: PoseLandmark[] | null = null;
              try {
                detected = landmarker.detectForVideo(video, lastDetectTs).landmarks?.[0] ?? null;
              } catch {
                detected = null;
              }
              lastLandmarks = detected;
              lastResult = processFrame(detected, canvas.width / canvas.height, now, "live");
            }

            ctx.save();
            if (mirrored) {
              ctx.translate(canvas.width, 0);
              ctx.scale(-1, 1);
            }
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            ctx.restore();

            if (lastLandmarks && lastResult) {
              drawSkeleton(ctx, lastLandmarks, lastResult.evaluation.measurable ? lastResult.evaluation.status : null, draw);
              drawAngleOverlay(ctx, lastLandmarks, lastResult.metrics, lastResult.evaluation, draw);
            }
          }
          rafRef.current = requestAnimationFrame(detectLoop);
        };
        rafRef.current = requestAnimationFrame(detectLoop);
      } catch (err) {
        if (cancelled()) return;
        liveRef.current = false;
        cancelFrame();
        releaseStream();
        releaseLandmarker();
        setCameraError(cameraErrorMessage(err));
        setCamera("off");
      }
    },
    [cancelFrame, processFrame, releaseLandmarker, releaseStream, resetCounter]
  );

  const toggleFacing = useCallback(async () => {
    const next: FacingMode = facingRef.current === "user" ? "environment" : "user";
    if (streamRef.current) {
      await startCamera(next);
    } else {
      facingRef.current = next;
      setFacingMode(next);
    }
  }, [startCamera]);

  const setDemoScenario = useCallback(
    (scenario: DemoScenario) => {
      scenarioRef.current = scenario;
      setDemoScenarioState(scenario);
      if (!liveRef.current) {
        // Immediately sample peak-depth phase (2000 ms in the 4 s rep cycle) so a form check sees the true scenario frame.
        const aspect = DEMO_WIDTH / DEMO_HEIGHT;
        const landmarks = demoLandmarks(exerciseRef.current, scenario, 2000, injuryRef.current, aspect);
        processFrame(landmarks, aspect, performance.now(), "demo");
      }
    },
    [processFrame]
  );

  // Guided demo loop: runs whenever the camera is not on (including while it is starting).
  useEffect(() => {
    if (camera === "on") return;
    let frame = 0;
    let stopped = false;

    const render = () => {
      if (stopped || liveRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d") ?? null;
      if (canvas && ctx) {
        if (canvas.width !== DEMO_WIDTH || canvas.height !== DEMO_HEIGHT) {
          canvas.width = DEMO_WIDTH;
          canvas.height = DEMO_HEIGHT;
        }
        const now = performance.now();
        const aspect = canvas.width / canvas.height;
        const draw: DrawOptions = { width: canvas.width, height: canvas.height, mirrored: false };
        const landmarks = demoLandmarks(exerciseRef.current, scenarioRef.current, now, injuryRef.current, aspect);
        const result = processFrame(landmarks, aspect, now, "demo");

        drawBackdrop(ctx, draw);
        drawSilhouette(ctx, landmarks, result.metrics.side, result.evaluation.status, draw);
        drawAngleOverlay(ctx, landmarks, result.metrics, result.evaluation, draw);
      }
      frame = requestAnimationFrame(render);
    };

    resetCounter();
    frame = requestAnimationFrame(render);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
    };
  }, [camera, processFrame, resetCounter]);

  // Unmount: stop the loop, the camera and the model.
  useEffect(() => {
    return () => {
      runTokenRef.current += 1;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      const landmarker = landmarkerRef.current;
      landmarkerRef.current = null;
      try {
        landmarker?.close();
      } catch {
        // Already closed.
      }
    };
  }, []);

  const getSnapshot = useCallback(() => latestRef.current, []);

  return {
    canvasRef,
    videoRef,
    telemetry,
    source: camera === "on" ? "live" : "demo",
    camera,
    facingMode,
    cameraError,
    demoScenario,
    setDemoScenario,
    startCamera,
    stopCamera,
    toggleFacing,
    resetCounter,
    getSnapshot,
  };
}
