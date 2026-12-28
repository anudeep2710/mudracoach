"use client";

import React, { useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { Wordmark } from "@/components/Mark";
import { langTag, sentenceCase } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";
import type { AuthActionResult } from "@/hooks/useAuth";
import type { ProfilePatch, UserProfile } from "@/lib/types";

// Stored values: saved to the profile and matched by the pose rules. Display goes through sentenceCase.
export const INJURY_OPTIONS = [
  "Right Knee",
  "Left Knee",
  "Lower Back",
  "Shoulders",
  "Wrists",
  "Neck",
] as const;

export const SETTING_OPTIONS = [
  { id: "local_gym", label: "Gym" },
  { id: "home_no_equipment", label: "Home, no equipment" },
  { id: "home_basic_equipment", label: "Home, basic equipment" },
  { id: "outdoor_park", label: "Outdoors" },
] as const;

export const GOAL_OPTIONS = [
  { id: "build_strength", label: "Build strength" },
  { id: "lose_fat", label: "Fat loss" },
  { id: "improve_mobility", label: "Fix posture and mobility" },
  { id: "rehab_recovery", label: "Injury rehab" },
] as const;

export const TONE_OPTIONS = [
  { id: "supportive", label: "Encouraging" },
  { id: "tough_love", label: "Direct" },
  { id: "calm", label: "Calm" },
  { id: "energetic", label: "Upbeat" },
] as const;

export const DIET_OPTIONS = [
  { id: "veg", label: "Vegetarian" },
  { id: "eggetarian", label: "Vegetarian with eggs" },
  { id: "non_veg", label: "Non-vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "jain", label: "Jain" },
] as const;

interface AuthGateProps {
  /** A signed-in user who has not finished onboarding. Sign-up and sign-in live on the landing page. */
  user: UserProfile;
  busy: boolean;
  error: string | null;
  onUpdateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  onClearError: () => void;
}

/** Two-step personalization shown once, right after an account is created. */
export default function AuthGate({ user, busy, error, onUpdateProfile, onClearError }: AuthGateProps) {
  const [saveError, setSaveError] = useState<string | null>(null);

  // 2-step personalization onboarding state
  const [step, setStep] = useState<1 | 2>(1);
  const [preferredLanguage, setPreferredLanguage] = useState(user.preferredLanguage || "hi-IN");
  const [workoutSetting, setWorkoutSetting] = useState(user.workoutSetting || "local_gym");
  const [fitnessGoal, setFitnessGoal] = useState(user.fitnessGoal || "build_strength");
  const [coachingTone, setCoachingTone] = useState(user.coachingTone || "supportive");
  const [dietPreference, setDietPreference] = useState(user.dietPreference || "veg");
  const [injuryFlags, setInjuryFlags] = useState<string[]>(user.injuryFlags);

  const toggleInjury = (flag: string) => {
    setInjuryFlags((prev) => (prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]));
  };

  const saveOnboarding = async (patch: ProfilePatch) => {
    setSaveError(null);
    onClearError();
    const result = await onUpdateProfile({ ...patch, onboardingComplete: true });
    if (!result.ok) setSaveError(result.error);
  };

  const handleCompleteOnboarding = async () => {
    await saveOnboarding({
      preferredLanguage,
      workoutSetting,
      fitnessGoal,
      coachingTone,
      dietPreference,
      injuryFlags,
    });
  };

  const handleSkipOnboarding = async () => {
    await saveOnboarding({ preferredLanguage });
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-page p-4 sm:p-6">
      <div className="card enter w-full max-w-xl space-y-6 rounded-2xl p-6 sm:p-8">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Wordmark nameClass="max-sm:hidden" />
            <span className="meta whitespace-nowrap">Step {step} of 2</span>
          </div>
          {step === 1 && (
            <button type="button" onClick={handleSkipOnboarding} disabled={busy} className="btn btn-ghost btn-sm -mr-3 whitespace-nowrap">
              Use defaults
            </button>
          )}
        </div>

        {(saveError || error) && (
          <p role="alert" className="rounded-lg border border-bad/30 bg-bad/5 px-4 py-3 text-sm text-bad">
            Could not save your profile. {saveError || error}
          </p>
        )}

        {step === 1 ? (
          <div className="space-y-6">
            <div>
              <h1 className="page-title">Move well, in your language</h1>
              <p className="page-sub">Pick the voice your spotter speaks in when it corrects your form mid-set</p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {INDIAN_LANGUAGES.map((lang) => {
                const active = preferredLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPreferredLanguage(lang.code)}
                    className="option"
                  >
                    <span>
                      <span lang={langTag(lang.code)} className="native block text-sm font-medium text-ink">
                        {lang.nativeName}
                      </span>
                      <span className="block text-xs text-ink-3">{lang.name}</span>
                    </span>
                    {active && <Check className="text-accent-ink" />}
                  </button>
                );
              })}
            </div>

            <button type="button" onClick={() => setStep(2)} className="btn btn-primary btn-lg w-full">
              Next
              <ArrowRight />
            </button>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="page-title">Tailor your spotter</h1>
              <p className="page-sub">
                Choose any areas you want your spotter to consider when giving cues.
              </p>
            </div>

            <div className="space-y-2">
              <div className="label">Areas to keep in mind (optional)</div>
              <div className="flex flex-wrap gap-2">
                {INJURY_OPTIONS.map((flag) => {
                  const selected = injuryFlags.includes(flag);
                  return (
                    <button
                      key={flag}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleInjury(flag)}
                      className="chip"
                    >
                      {selected && <Check className="text-accent-ink" />}
                      {sentenceCase(flag)}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="label">Where you train</div>
                <div className="grid grid-cols-2 gap-2">
                  {SETTING_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={workoutSetting === opt.id}
                      onClick={() => setWorkoutSetting(opt.id)}
                      className="chip h-auto py-2 text-center"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="label">Primary goal</div>
                <div className="grid grid-cols-2 gap-2">
                  {GOAL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={fitnessGoal === opt.id}
                      onClick={() => setFitnessGoal(opt.id)}
                      className="chip h-auto py-2 text-center"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-2">
                <div className="label">Coaching style</div>
                <div className="flex flex-col gap-2">
                  {TONE_OPTIONS.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={coachingTone === t.id}
                      onClick={() => setCoachingTone(t.id)}
                      className="option"
                    >
                      <span className="text-[13px] font-medium text-ink">{t.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="label">Food preferences</div>
                <div className="flex flex-col gap-2">
                  {DIET_OPTIONS.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      aria-pressed={dietPreference === d.id}
                      onClick={() => setDietPreference(d.id)}
                      className="chip justify-start"
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="btn btn-secondary btn-lg">
                Back
              </button>
              <button
                type="button"
                onClick={handleCompleteOnboarding}
                disabled={busy}
                className="btn btn-primary btn-lg flex-1"
              >
                {busy ? "Saving profile" : "Open Spotter"}
                <ArrowRight />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
