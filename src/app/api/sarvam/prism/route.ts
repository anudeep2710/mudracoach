import { NextRequest } from "next/server";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import {
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";
import type { UserProfile } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 15;

const ACTIONS = ["continue_rep", "correct_form", "modify_easier", "stop_and_rest"] as const;

interface PrismData {
  injuryRiskProb: number;
  formQualityScore: number;
  recommendedAction: string;
  actionProbabilities: Record<string, number>;
  /** "sarvam_prism" for a real model decision, "local_rules" for the rule-based preview. */
  source: "sarvam_prism" | "local_rules";
  personalized: boolean;
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function angle(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 360
    ? Math.round(value * 10) / 10
    : null;
}

function clamp01(n: number): number {
  return Number(Math.min(1, Math.max(0, n)).toFixed(3));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Which saved injury flags are relevant to this exercise (simple keyword match). */
function flaggedForExercise(user: UserProfile | null, exercise: string): boolean {
  if (!user || user.injuryFlags.length === 0) return false;
  const flags = user.injuryFlags.join(" ").toLowerCase();
  const ex = exercise.toLowerCase();
  const lowerBody = /squat|lunge|jump|step|deadlift/.test(ex);
  const upperBody = /push|press|plank|pull|dip/.test(ex);
  if (lowerBody && /knee|ghutn|ankle|hip|back|spine|kamar/.test(flags)) return true;
  if (upperBody && /shoulder|kandh|wrist|elbow|back|spine|neck/.test(flags)) return true;
  return false;
}

// Transparent rule-based estimate. Only ever returned as mode "preview" with source "local_rules":
// these numbers come from fixed thresholds, not from a model, and are labelled that way.
function localRules(
  user: UserProfile | null,
  exercise: string,
  kneeAngle: number | null,
  backAngle: number | null,
  userNote: string
): PrismData {
  const painMention = /pain|dard|hurt|tight|injur|valikk|novu|noppi|byatha|dukh/i.test(userNote);
  const flagged = flaggedForExercise(user, exercise);
  const badKnee = /squat/i.test(exercise) && kneeAngle !== null && (kneeAngle < 65 || kneeAngle > 155);
  const badBack = backAngle !== null && backAngle < 58;
  const drift = badKnee || badBack;

  const action: (typeof ACTIONS)[number] = painMention || flagged ? "modify_easier" : drift ? "correct_form" : "continue_rep";
  const risk = painMention ? 0.8 : flagged ? 0.55 : drift ? 0.6 : 0.15;
  const form = drift ? 0.5 : painMention ? 0.6 : 0.85;

  // Spread: 0.7 on the chosen action, the rest shared equally. Sums to 1.
  const actionProbabilities: Record<string, number> = {};
  for (const a of ACTIONS) actionProbabilities[a] = a === action ? 0.7 : 0.1;

  return {
    injuryRiskProb: risk,
    formQualityScore: form,
    recommendedAction: action,
    actionProbabilities,
    source: "local_rules",
    personalized: flagged,
  };
}

/** Reads a probability-like number out of the shapes a Decisions API answer may take. Null if none found. */
function readInjuryRisk(node: unknown): number | null {
  if (typeof node === "boolean") return node ? 1 : 0;
  const direct = num(node);
  if (direct !== null) return direct;
  if (!isRecord(node)) return null;
  if (num(node.noul) !== null) return num(node.noul);
  const probs = node.probabilities;
  if (isRecord(probs) && num(probs.true) !== null) return num(probs.true);
  return num(node.probability) ?? num(node.score) ?? null;
}

function readFormQuality(node: unknown): number | null {
  const direct = num(node);
  if (direct !== null) return direct > 1 ? direct / 4 : direct;
  if (!isRecord(node)) return null;
  const legendMax = isRecord(node.legend) ? Math.max(1, Object.keys(node.legend).length - 1) : 4;
  const score = num(node.score) ?? num(node.expected_value) ?? num(node.value);
  if (score !== null) {
    return isRecord(node.legend) || score > 1 ? score / legendMax : score;
  }
  const list: unknown = node.probabilities;
  if (Array.isArray(list)) {
    const probs = (list as unknown[]).filter((p): p is number => typeof p === "number" && Number.isFinite(p));
    if (probs.length > 0 && probs.length === list.length) {
      return probs.reduce((acc, p, idx) => acc + p * (idx / Math.max(1, probs.length - 1)), 0);
    }
  }
  return null;
}

function readAction(node: unknown): { action: string; probabilities: Record<string, number> } | null {
  if (typeof node === "string" && node) return { action: node, probabilities: {} };
  if (!isRecord(node)) return null;

  const probabilities: Record<string, number> = {};
  const rawProbs: unknown = node.probabilities;
  if (isRecord(rawProbs)) {
    for (const [key, value] of Object.entries(rawProbs)) {
      const p = num(value);
      if (p !== null) probabilities[key] = clamp01(p);
    }
  }
  const named = [node.choice, node.answer, node.value].find((v): v is string => typeof v === "string" && v.length > 0);
  const top = Object.entries(probabilities).sort((a, b) => b[1] - a[1])[0]?.[0];
  const action = named ?? top;
  return action ? { action, probabilities } : null;
}

// Product 2: Sarvam Prism (System-1 Decisions API), with the signed-in user's profile in the decision state.
// Endpoint: POST https://api.sarvam.ai/v2/systemone
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 16 * 1024);

    const exercise = clip(body.exercise, 80) || "Squat";
    const kneeAngle = angle(body.kneeAngle);
    const backAngle = angle(body.backAngle);
    const elbowAngle = angle(body.elbowAngle);
    const shoulderSymmetry = angle(body.shoulderSymmetry);
    const userNote = clip(body.userNote, 600);
    const documentContext = clip(body.documentContext, 2000);

    const preview = (reason: string) =>
      sarvamResponse<PrismData>({
        mode: "preview",
        reason: `${reason} These numbers are a simple rule-based estimate, not a Sarvam Prism decision.`,
        data: localRules(user, exercise, kneeAngle, backAngle, userNote),
        latencyMs: Date.now() - startedAt,
      });

    const gate = await liveGate(req, user);
    if (!gate.live) return preview(gate.reason);

    const stateObj = {
      exercise,
      biomechanics: {
        knee_angle_deg: kneeAngle ?? "not measured",
        torso_back_angle_deg: backAngle ?? "not measured",
        ...(elbowAngle !== null ? { elbow_angle_deg: elbowAngle } : {}),
        shoulder_symmetry_pct: shoulderSymmetry ?? "not measured",
      },
      athlete_voice_input: userNote || "Nothing said by the athlete.",
      medical_or_food_context: documentContext || "No document uploaded.",
      athlete_profile: {
        name: user.fullName,
        injury_flags: user.injuryFlags.length ? user.injuryFlags : "none reported",
        active_physio_note: user.activePhysioNote
          ? user.activePhysioNote.slice(0, 1200)
          : user.physioNoteUnreadable
          ? "a note is saved but could not be read just now, so assume there are restrictions and keep advice gentle"
          : "none",
        coaching_tone: user.coachingTone,
        workout_setting: user.workoutSetting,
        fitness_goal: user.fitnessGoal,
        diet_preference: user.dietPreference,
        experience_level: user.experienceLevel,
      },
    };

  // Decisions API schema: only type, instructions, criteria are allowed per question.
  const payload = {
    model: "sarvam-prism",
    state: stateObj,
    questions: {
      injury_risk: {
        type: "noul",
        instructions:
          "Is there a meaningful injury risk right now based on the joint angles, reported pain, the athlete's saved injury flags, their physio note, or the medical context?",
        criteria: {
          true: "Athlete mentions joint pain/strain, unsafe back rounding (<60 deg), extreme knee collapse, the exercise loads a flagged injury area, or it conflicts with the physio note.",
          false: "Safe joint alignment, no pain, and nothing in the profile or physio note that this exercise aggravates.",
        },
      },
      form_quality: {
        type: "score",
        instructions: "Rate the current biomechanical exercise form quality from unsafe to optimal.",
        criteria: [
          "Unsafe form with clear joint strain",
          "Poor alignment needing immediate cue",
          "Acceptable form with minor drift",
          "Strong controlled form",
          "Optimal textbook alignment",
        ],
      },
      recommended_action: {
        type: "choice",
        instructions:
          "Select the single best real-time coaching action to execute next, respecting the athlete's injury flags and physio note.",
        criteria: {
          continue_rep: "Form is safe and controlled; reinforce momentum",
          correct_form: "Form drifted (e.g., knee forward or rounded back); play immediate voice correction cue",
          modify_easier:
            "Athlete reports mild pain or fatigue, or the exercise stresses a flagged injury area or physio restriction; swap to a joint-safe regression",
          stop_and_rest: "Severe pain or acute injury hazard detected; halt workout immediately",
        },
      },
    },
  };

  try {
    const res = await sarvamFetch(
      "/v2/systemone",
      { method: "POST", headers: sarvamHeaders(gate.apiKey, "application/json"), body: JSON.stringify(payload) },
      8000
    );
    if (!res.ok) return preview(await upstreamFailureReason("Sarvam Prism", res));

    const raw: unknown = await res.json();
    const rawRecord = isRecord(raw) ? raw : {};
    const container = [rawRecord.results, rawRecord.answers, rawRecord.outputs].find(isRecord) ?? rawRecord;

    const injuryRisk = readInjuryRisk(container.injury_risk);
    const formQuality = readFormQuality(container.form_quality);
    const action = readAction(container.recommended_action);

    // If any answer cannot be read, do not fill the gap with made-up numbers and call it live.
    if (injuryRisk === null || formQuality === null || action === null) {
      console.warn("[sarvam] Prism response shape not recognised. Top-level keys:", Object.keys(rawRecord).slice(0, 12));
      return preview("Sarvam Prism answered, but in a format this server could not read.");
    }

    return sarvamResponse<PrismData>({
      mode: "live",
      data: {
        injuryRiskProb: clamp01(injuryRisk),
        formQualityScore: clamp01(formQuality),
        recommendedAction: action.action,
        actionProbabilities: action.probabilities,
        source: "sarvam_prism",
        personalized: user !== null,
      },
      latencyMs: Date.now() - startedAt,
    });
    } catch (err) {
      return preview(thrownFailureReason("Sarvam Prism", err));
    }
  });
}
