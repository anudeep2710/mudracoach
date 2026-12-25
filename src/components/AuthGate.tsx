"use client";

import React, { useState } from "react";
import { ArrowRight, Check, Volume2 } from "lucide-react";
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

const GOAL_OPTIONS = [
  { id: "build_strength", label: "Build strength" },
  { id: "lose_fat", label: "Fat loss" },
  { id: "improve_mobility", label: "Fix posture" },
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
  user: UserProfile | null;
  busy: boolean;
  error: string | null;
  onSignIn: (input: { email: string; password: string }) => Promise<AuthActionResult>;
  onSignUp: (input: { email: string; password: string; fullName: string }) => Promise<AuthActionResult>;
  onGuest: () => Promise<AuthActionResult>;
  onUpdateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  onClearError: () => void;
}

type AuthField = "name" | "email" | "password";
type FieldErrors = Partial<Record<AuthField, string>>;

// Side-on squat in drift, in stage coordinates. The readouts below are measured from these points.
const POSE = {
  ankle: [300, 372],
  knee: [370, 312],
  hip: [290, 257],
  shoulder: [345, 177],
  ear: [360, 140],
  elbow: [392, 212],
  wrist: [438, 196],
} as const;

const DRIFT = "#e2a336";
const FAR = "rgba(170, 163, 152, 0.45)";
const JOINT = "#efe9de";

function seg(a: readonly [number, number], b: readonly [number, number]) {
  return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
}

/** What the product does, drawn the way the live stage draws it: figure, judged joints, degree readouts, spoken cue. */
function StagePreview() {
  const hindi = INDIAN_LANGUAGES[0];
  const p = POSE;
  return (
    <div
      role="img"
      aria-label="Sample squat. Knee at 75 degrees, back at 55 degrees, with a voice cue in Hindi."
      className="relative aspect-[4/5] w-full overflow-hidden bg-stage sm:aspect-[4/3] lg:aspect-auto lg:h-full"
    >
      <svg viewBox="0 0 640 480" preserveAspectRatio="xMidYMid meet" className="h-full w-full" aria-hidden="true">
        <line x1="60" y1="392" x2="580" y2="392" stroke="rgba(239, 233, 222, 0.22)" strokeWidth="2" />

        <g stroke={FAR} strokeWidth="11" strokeLinecap="round" transform="translate(12 -4)">
          <line {...seg(p.ankle, p.knee)} />
          <line {...seg(p.knee, p.hip)} />
          <line {...seg(p.shoulder, p.elbow)} />
          <line {...seg(p.elbow, p.wrist)} />
        </g>

        <g stroke={DRIFT} strokeLinecap="round">
          <line {...seg(p.hip, p.shoulder)} strokeWidth="24" />
          <line {...seg(p.shoulder, p.ear)} strokeWidth="9" />
          <g strokeWidth="13">
            <line {...seg(p.ankle, p.knee)} />
            <line {...seg(p.knee, p.hip)} />
            <line {...seg(p.shoulder, p.elbow)} />
            <line {...seg(p.elbow, p.wrist)} />
          </g>
        </g>
        <circle cx={p.ear[0]} cy={p.ear[1]} r="15" fill={DRIFT} />

        <g fill={JOINT}>
          {[p.ankle, p.knee, p.hip, p.shoulder, p.elbow, p.wrist].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5" />
          ))}
        </g>

        {/* Degree readouts at the two judged joints */}
        <g className="font-mono" fontSize="13" fontWeight="500">
          <circle cx={p.knee[0]} cy={p.knee[1]} r="11" fill="none" stroke={DRIFT} strokeWidth="2" />
          <rect x="390" y="300" width="84" height="24" rx="4" fill="#161513" stroke="rgba(239, 233, 222, 0.16)" />
          <text x="400" y="317" fill={DRIFT}>
            Knee 75°
          </text>

          <circle cx={p.hip[0]} cy={p.hip[1]} r="11" fill="none" stroke={DRIFT} strokeWidth="2" />
          <rect x="182" y="245" width="84" height="24" rx="4" fill="#161513" stroke="rgba(239, 233, 222, 0.16)" />
          <text x="192" y="262" fill={DRIFT}>
            Back 55°
          </text>
        </g>
      </svg>

      <div className="absolute left-4 top-4 flex flex-wrap items-center gap-2">
        <span className="basis-full text-sm font-medium text-stage-ink">Sample squat</span>
        <div className="flex h-8 items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 text-[13px] text-stage-ink-2">
          <span>Reps</span>
          <span className="figure text-sm text-stage-ink">7</span>
        </div>
        <div className="flex h-8 items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 text-[13px] text-stage-ink">
          <span className="dot" data-tone="stage-warn" />
          Leaning too far forward
        </div>
      </div>

      <div className="absolute bottom-4 left-4 right-4 rounded-lg border border-stage-line bg-stage-raised px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-stage-ink-2">
          <Volume2 />
          <span>
            Voice cue · <span lang="hi">{hindi.nativeName}</span>
          </span>
        </div>
        <p lang="hi" className="native mt-1 text-base text-stage-ink">
          {hindi.sampleSquatCue}
        </p>
      </div>
    </div>
  );
}

export default function AuthGate({
  user,
  busy,
  error,
  onSignIn,
  onSignUp,
  onGuest,
  onUpdateProfile,
  onClearError,
}: AuthGateProps) {
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signup");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState<"signin" | "signup" | "guest" | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // 2-step personalization onboarding state
  const [step, setStep] = useState<1 | 2>(1);
  const [preferredLanguage, setPreferredLanguage] = useState(user?.preferredLanguage || "hi-IN");
  const [workoutSetting, setWorkoutSetting] = useState(user?.workoutSetting || "local_gym");
  const [fitnessGoal, setFitnessGoal] = useState(user?.fitnessGoal || "build_strength");
  const [coachingTone, setCoachingTone] = useState(user?.coachingTone || "supportive");
  const [dietPreference, setDietPreference] = useState(user?.dietPreference || "veg");
  const [injuryFlags, setInjuryFlags] = useState<string[]>(user?.injuryFlags ?? []);

  const toggleInjury = (flag: string) => {
    setInjuryFlags((prev) => (prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]));
  };

  const switchTab = (tab: "signin" | "signup") => {
    setAuthTab(tab);
    setFieldErrors({});
    onClearError();
  };

  const handleAuthSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy || pending) return;
    onClearError();
    const errors: FieldErrors = {};
    if (authTab === "signup" && !fullName.trim()) errors.name = "Enter your name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = "Enter a valid email address";
    if (!password) errors.password = "Enter your password";
    else if (authTab === "signup" && password.trim().length < 8) errors.password = "Use at least 8 characters, excluding spaces at the ends";
    setFieldErrors(errors);
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      e.currentTarget.querySelector<HTMLInputElement>(`#auth-${firstError}`)?.focus();
      return;
    }
    setPending(authTab);
    try {
      if (authTab === "signup") {
        await onSignUp({ email: email.trim(), password, fullName: fullName.trim() });
      } else {
        await onSignIn({ email: email.trim(), password });
      }
    } finally {
      setPending(null);
    }
  };

  const handleGuest = async () => {
    if (busy || pending) return;
    setFieldErrors({});
    onClearError();
    setPending("guest");
    try {
      await onGuest();
    } finally {
      setPending(null);
    }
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

  // Signed in but onboarding incomplete -> two-step personalization
  if (user && !user.onboardingComplete) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-page p-4 sm:p-6">
        <div className="card enter w-full max-w-xl space-y-6 rounded-2xl p-6 sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <Wordmark />
              <span className="meta">Step {step} of 2</span>
            </div>
            <button type="button" onClick={handleSkipOnboarding} disabled={busy} className="btn btn-ghost btn-sm -mr-3">
              Skip for now
            </button>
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

  // Signed-out landing: the pitch and the form on one side, the product on the other
  const locked = busy || pending !== null;
  const guestButton = (className: string) => (
    <button type="button" onClick={handleGuest} disabled={locked} className={className}>
      {pending === "guest" ? "Opening guest access..." : "Try without an account"}
    </button>
  );

  return (
    <div className="grid min-h-dvh grid-cols-1 bg-page lg:grid-cols-2">
      <div className="enter flex flex-col px-6 py-6 sm:px-10 lg:px-16 lg:py-8">
        <Wordmark />

        <div className="mx-auto flex w-full max-w-[520px] flex-1 flex-col justify-center py-12 lg:mx-0">
          <h1 className="mt-4 text-[32px] font-medium leading-9 text-ink sm:text-[44px] sm:leading-[48px] sm:tracking-[-0.02em]">
            A spotter for your next set
          </h1>

          <p className="mt-6 max-w-[36rem] text-base leading-7 text-ink-2 sm:text-lg">
            Set your phone on a steady surface. Get spoken form cues in your coaching language.
          </p>

          <div className="mt-10 max-w-sm space-y-4">
            {guestButton("btn btn-secondary btn-lg w-full lg:hidden")}
            <div className="seg" role="group" aria-label="Account">
              <button type="button" disabled={locked} aria-pressed={authTab === "signup"} onClick={() => switchTab("signup")}>
                Sign up
              </button>
              <button type="button" disabled={locked} aria-pressed={authTab === "signin"} onClick={() => switchTab("signin")}>
                Sign in
              </button>
            </div>

            <form noValidate onSubmit={handleAuthSubmit} className="space-y-3">
              {authTab === "signup" && (
                <div className="space-y-1">
                  <label className="label" htmlFor="auth-name">
                    Your name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    autoComplete="name"
                    required
                    maxLength={80}
                    aria-invalid={Boolean(fieldErrors.name)}
                    aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="field"
                  />
                  {fieldErrors.name && <p id="auth-name-error" role="alert" className="text-[13px] text-bad">{fieldErrors.name}</p>}
                </div>
              )}

              <div className="space-y-1">
                <label className="label" htmlFor="auth-email">
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={254}
                  aria-invalid={Boolean(fieldErrors.email)}
                  aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="field"
                />
                {fieldErrors.email && <p id="auth-email-error" role="alert" className="text-[13px] text-bad">{fieldErrors.email}</p>}
              </div>

              <div className="space-y-1">
                <label className="label" htmlFor="auth-password">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  autoComplete={authTab === "signup" ? "new-password" : "current-password"}
                  required
                  maxLength={authTab === "signup" ? 200 : undefined}
                  aria-invalid={Boolean(fieldErrors.password)}
                  aria-describedby={[
                    authTab === "signup" && "auth-password-hint",
                    fieldErrors.password && "auth-password-error",
                  ].filter(Boolean).join(" ") || undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field"
                />
                {authTab === "signup" && <p id="auth-password-hint" className="text-[13px] text-ink-2">Use at least 8 characters</p>}
                {fieldErrors.password && <p id="auth-password-error" role="alert" className="text-[13px] text-bad">{fieldErrors.password}</p>}
              </div>

              {error && (
                <p role="alert" className="flex items-start gap-2 text-[13px] text-bad">
                  <span className="dot mt-1.5" data-tone="bad" />
                  <span>{error}</span>
                </p>
              )}

              <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                <button type="submit" disabled={locked} className="btn btn-primary btn-lg flex-1">
                  {authTab === "signup"
                    ? (pending === "signup" ? "Creating account..." : "Create account")
                    : (pending === "signin" ? "Signing in..." : "Sign in")}
                </button>
                {guestButton("btn btn-secondary btn-lg hidden flex-1 lg:inline-flex")}
              </div>
            </form>
          </div>
        </div>

        <p className="text-[13px] text-ink-3">
          Powered by Sarvam AI · 10 Indian languages · Private per-account history
        </p>
      </div>

      {/* The product, as it looks mid-set */}
      <div className="flex flex-col bg-stage lg:sticky lg:top-0 lg:h-dvh">
        <div className="min-h-0 flex-1">
          <StagePreview />
        </div>
        <dl className="grid grid-cols-1 gap-6 border-t border-stage-line p-6 text-[13px] sm:grid-cols-2 lg:px-10 lg:py-8">
          <div>
            <dt className="font-medium text-stage-ink">Joint-aware spotting</dt>
            <dd className="mt-1 text-stage-ink-2">
              Knee and spine thresholds tighten from your profile and physio chart
            </dd>
          </div>
          <div>
            <dt className="font-medium text-stage-ink">Desktop and mobile PWA</dt>
            <dd className="mt-1 text-stage-ink-2">
              Install it to your phone&apos;s home screen for hands-free coaching on the gym floor
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
