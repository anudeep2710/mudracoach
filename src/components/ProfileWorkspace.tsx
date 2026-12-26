"use client";

import React, { useState } from "react";
import { Check, LogOut } from "lucide-react";
import { DIET_OPTIONS, INJURY_OPTIONS, SETTING_OPTIONS, TONE_OPTIONS } from "@/components/AuthGate";
import type { AuthActionResult } from "@/hooks/useAuth";
import { initialsOf, langTag, sentenceCase } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";
import type { ProfilePatch, UserProfile } from "@/lib/types";

interface ProfileWorkspaceProps {
  user: UserProfile;
  busy: boolean;
  onUpdateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  onUpgradeGuest: (input: { email: string; password: string; fullName: string }) => Promise<AuthActionResult>;
  onSignOut: () => Promise<void>;
}

export default function ProfileWorkspace({
  user,
  busy,
  onUpdateProfile,
  onUpgradeGuest,
  onSignOut,
}: ProfileWorkspaceProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [preferredLanguage, setPreferredLanguage] = useState(user.preferredLanguage);
  const [coachingTone, setCoachingTone] = useState(user.coachingTone);
  const [workoutSetting, setWorkoutSetting] = useState(user.workoutSetting);
  const [fitnessGoal, setFitnessGoal] = useState(user.fitnessGoal);
  const [experienceLevel, setExperienceLevel] = useState(user.experienceLevel);
  const [dietPreference, setDietPreference] = useState(user.dietPreference);
  const [age, setAge] = useState<string>(user.age !== null ? String(user.age) : "");
  const [heightCm, setHeightCm] = useState<string>(user.heightCm !== null ? String(user.heightCm) : "");
  const [weightKg, setWeightKg] = useState<string>(user.weightKg !== null ? String(user.weightKg) : "");
  const [injuryFlags, setInjuryFlags] = useState<string[]>(user.injuryFlags);
  const [activePhysioNote, setActivePhysioNote] = useState(user.activePhysioNote);
  const [savedToast, setSavedToast] = useState(false);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  // Guest-to-account upgrade state
  const [upgradeEmail, setUpgradeEmail] = useState("");
  const [upgradePassword, setUpgradePassword] = useState("");
  const [upgradeMsg, setUpgradeMsg] = useState<string | null>(null);

  const toggleInjury = (flag: string) => {
    setInjuryFlags((prev) => (prev.includes(flag) ? prev.filter((f) => f !== flag) : [...prev, flag]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedToast(false);
    const toInt = (val: string) => {
      const n = Number(val);
      return val.trim() && Number.isFinite(n) ? Math.round(n) : null;
    };

    const res = await onUpdateProfile({
      fullName: fullName.trim() || user.fullName,
      preferredLanguage,
      coachingTone,
      workoutSetting,
      fitnessGoal,
      experienceLevel,
      dietPreference,
      age: toInt(age),
      heightCm: toInt(heightCm),
      weightKg: toInt(weightKg),
      injuryFlags,
      activePhysioNote,
      onboardingComplete: true,
    });
    if (res.ok) {
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 3000);
    }
  };

  const handleUpgrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setUpgradeMsg(null);
    if (!upgradeEmail.trim() || upgradePassword.trim().length < 8) {
      setUpgradeMsg("Enter a valid email and a password of at least 8 characters");
      return;
    }
    const res = await onUpgradeGuest({
      email: upgradeEmail.trim(),
      password: upgradePassword,
      fullName: fullName.trim() || "Athlete",
    });
    if (res.ok) {
      setUpgradeEmail("");
      setUpgradePassword("");
      setUpgradeMsg("Account created. Your sets and scans are now synced");
    } else {
      setUpgradeMsg(res.error);
    }
  };

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-xl bg-ink text-base font-medium text-white">
            {initialsOf(user.fullName)}
          </div>
          <div>
            <h1 className="page-title">{user.fullName}</h1>
            <p className="mt-1 text-[13px] text-ink-2">
              {user.isGuest ? "Guest session. Create an account below to sync across devices" : user.email}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => user.isGuest ? setConfirmSignOut(true) : void onSignOut()}
          disabled={busy}
          aria-expanded={user.isGuest ? confirmSignOut : undefined}
          aria-controls={user.isGuest && confirmSignOut ? "guest-sign-out" : undefined}
          className="btn btn-secondary"
        >
          <LogOut className="text-ink-3" />
          Sign out
        </button>
      </div>

      {user.isGuest && confirmSignOut && (
        <section id="guest-sign-out" aria-label="Confirm sign out" className="card space-y-3 p-5">
          <p role="status" className="text-sm text-ink">
            Create an account to keep access to this training log after you sign out
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => setConfirmSignOut(false)} className="btn btn-primary">
              Keep training
            </button>
            <button type="button" onClick={() => void onSignOut()} disabled={busy} className="btn btn-secondary">
              Sign out
            </button>
          </div>
        </section>
      )}

      {user.isGuest && (
        <form onSubmit={handleUpgrade} className="card space-y-3 p-5">
          <div>
            <h2 className="section-title">Keep your workouts</h2>
            <p className="text-[13px] text-ink-2">Turn this guest session into an account so your history is saved</p>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <input
              type="email"
              aria-label="Email"
              value={upgradeEmail}
              onChange={(e) => setUpgradeEmail(e.target.value)}
              placeholder="you@example.com"
              className="field"
            />
            <input
              type="password"
              aria-label="Password"
              value={upgradePassword}
              onChange={(e) => setUpgradePassword(e.target.value)}
              autoComplete="new-password"
              maxLength={200}
              placeholder="Use at least 8 characters"
              className="field"
            />
            <button type="submit" disabled={busy} className="btn btn-primary h-10">
              Create account
            </button>
          </div>
          {upgradeMsg && (
            <p role="status" className="text-[13px] text-ink-2">
              {upgradeMsg}
            </p>
          )}
        </form>
      )}

      <form onSubmit={handleSave} className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left: who you are and how you train */}
        <div className="space-y-6 lg:col-span-7">
          <section className="card space-y-4 p-5">
            <div>
              <h2 className="section-title">About you</h2>
              <p className="text-[13px] text-ink-2">Used to size advice to your body. Age, height and weight are optional.</p>
            </div>
            <div className="space-y-1">
              <label className="label" htmlFor="prof-name">
                Display name
              </label>
              <input
                id="prof-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="field"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="label" htmlFor="prof-age">
                  Age
                </label>
                <input
                  id="prof-age"
                  type="number"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="e.g. 28"
                  className="field figure font-normal"
                />
              </div>
              <div className="space-y-1">
                <label className="label" htmlFor="prof-height">
                  Height, cm
                </label>
                <input
                  id="prof-height"
                  type="number"
                  value={heightCm}
                  onChange={(e) => setHeightCm(e.target.value)}
                  placeholder="e.g. 170"
                  className="field figure font-normal"
                />
              </div>
              <div className="space-y-1">
                <label className="label" htmlFor="prof-weight">
                  Weight, kg
                </label>
                <input
                  id="prof-weight"
                  type="number"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="e.g. 65"
                  className="field figure font-normal"
                />
              </div>
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <div>
              <h2 className="section-title">Training</h2>
              <p className="text-[13px] text-ink-2">Your goal, level and where you train shape every suggestion.</p>
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="label" htmlFor="prof-goal">
                  Primary goal
                </label>
                <select
                  id="prof-goal"
                  value={fitnessGoal}
                  onChange={(e) => setFitnessGoal(e.target.value)}
                  className="field"
                >
                  <option value="build_strength">Build strength</option>
                  <option value="lose_fat">Lose fat</option>
                  <option value="improve_mobility">Fix posture and mobility</option>
                  <option value="rehab_recovery">Injury rehab</option>
                  <option value="general_fitness">General fitness</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="label" htmlFor="prof-setting">
                  Where you train
                </label>
                <select
                  id="prof-setting"
                  value={workoutSetting}
                  onChange={(e) => setWorkoutSetting(e.target.value)}
                  className="field"
                >
                  {SETTING_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <label className="label" htmlFor="prof-tone">
                  Coaching style
                </label>
                <select
                  id="prof-tone"
                  value={coachingTone}
                  onChange={(e) => setCoachingTone(e.target.value)}
                  className="field"
                >
                  {TONE_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
                </select>
              </div>
              <div className="space-y-1">
                <div className="label" id="prof-exp">
                  Experience
                </div>
                <div className="seg w-full" role="group" aria-labelledby="prof-exp">
                  {(["beginner", "intermediate", "advanced"] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={experienceLevel === lvl}
                      onClick={() => setExperienceLevel(lvl)}
                      className="flex-1"
                    >
                      {sentenceCase(lvl)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right: language, food and what to be careful with */}
        <div className="space-y-6 lg:col-span-5">
          <section className="card space-y-4 p-5">
            <div>
              <h2 className="section-title">Language and food</h2>
              <p className="text-[13px] text-ink-2">Cues are spoken in this language. Food ideas follow your diet.</p>
            </div>
            <div className="space-y-1">
              <label className="label" htmlFor="prof-lang">
                Coaching language
              </label>
              <select
                id="prof-lang"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="field"
              >
                {INDIAN_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code} lang={langTag(l.code)}>
                    {l.nativeName} ({l.name})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="label" htmlFor="prof-diet">
                Food preferences
              </label>
              <select
                id="prof-diet"
                value={dietPreference}
                onChange={(e) => setDietPreference(e.target.value)}
                className="field"
              >
                {DIET_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </div>
          </section>

          <section className="card space-y-4 p-5">
            <div>
              <h2 className="section-title">Areas to keep in mind</h2>
              <p className="text-[13px] text-ink-2">Select any areas you want Spotter to consider when giving cues.</p>
            </div>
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
            <div className="space-y-1">
              <label className="label" htmlFor="prof-physio">
                Notes from your physio or doctor (optional)
              </label>
              <textarea
                id="prof-physio"
                rows={4}
                value={activePhysioNote}
                onChange={(e) => setActivePhysioNote(e.target.value)}
                className="field"
              />
            </div>
          </section>
        </div>

        <div className="flex flex-wrap items-center gap-4 lg:col-span-12">
          <button type="submit" disabled={busy} className="btn btn-primary btn-lg">
            {busy ? "Saving" : "Save profile"}
          </button>
          {savedToast && (
            <span role="status" className="inline-flex items-center gap-2 text-[13px] text-ink-2">
              <Check className="text-ok" />
              Saved and synced to the live spotter
            </span>
          )}
        </div>
      </form>
    </div>
  );
}
