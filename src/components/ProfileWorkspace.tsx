"use client";

import { requestTour } from "@/lib/tour";
import React, { useEffect, useRef, useState } from "react";
import { Check, LogOut } from "lucide-react";
import ActiveSessions from "@/components/ActiveSessions";
import AthleteSnapshot from "@/components/AthleteSnapshot";
import { DIET_OPTIONS, GOAL_OPTIONS, INJURY_OPTIONS, SETTING_OPTIONS, TONE_OPTIONS } from "@/components/AuthGate";
import type { AuthActionResult } from "@/hooks/useAuth";
import type { UseCoachResult } from "@/hooks/useCoach";
import { suggestedTarget } from "@/lib/dailyTarget";
import { readPhysioDraft, writePhysioDraft } from "@/lib/drafts";
import { initialsOf, langTag, sentenceCase } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";
import type { DocumentScan, ProfilePatch, UserProfile, UserQuota } from "@/lib/types";

interface ProfileWorkspaceProps {
  user: UserProfile;
  coach: UseCoachResult;
  /** Opens a saved scan on the Scan tab. */
  onOpenScan: (scan: DocumentScan) => void;
  quota: UserQuota | null;
  quotaUnavailable?: boolean;
  busy: boolean;
  onUpdateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  onSignOut: () => Promise<void>;
}

export default function ProfileWorkspace({
  user,
  coach,
  onOpenScan,
  quota,
  quotaUnavailable = false,
  busy,
  onUpdateProfile,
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
  const [targetSets, setTargetSets] = useState(user.dailyTargetSets !== null ? String(user.dailyTargetSets) : "");
  const [targetReps, setTargetReps] = useState(user.dailyTargetReps !== null ? String(user.dailyTargetReps) : "");
  // Optional details stay folded away until they hold something.
  const [bodyOpen, setBodyOpen] = useState(user.age !== null || user.heightCm !== null || user.weightKg !== null);
  const [targetOpen, setTargetOpen] = useState(user.dailyTargetSets !== null || user.dailyTargetReps !== null);

  // The physio note keeps an unsaved edit in this tab. `noteBase` is the saved note the edit started from.
  const [noteBase, setNoteBase] = useState(user.activePhysioNote);
  const [activePhysioNote, setActivePhysioNote] = useState(user.activePhysioNote);
  const [noteRestored, setNoteRestored] = useState(false);
  const noteEdited = activePhysioNote !== noteBase;
  const noteMovedOn = noteEdited && user.activePhysioNote !== noteBase;
  useEffect(() => {
    const draft = readPhysioDraft(user.id, user.activePhysioNote);
    if (draft === null) return;
    setActivePhysioNote(draft);
    setNoteRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the screen opens
  }, []);
  // A note saved elsewhere is followed only while nothing is being typed here.
  useEffect(() => {
    if (noteEdited || user.activePhysioNote === noteBase) return;
    setNoteBase(user.activePhysioNote);
    setActivePhysioNote(user.activePhysioNote);
  }, [noteEdited, noteBase, user.activePhysioNote]);
  const noteRef = useRef(activePhysioNote);
  noteRef.current = activePhysioNote;
  const editNote = (text: string) => {
    setActivePhysioNote(text);
    writePhysioDraft(user.id, noteBase, text);
  };
  const resetNote = (saved: string) => {
    setNoteBase(saved);
    setActivePhysioNote(saved);
    setNoteRestored(false);
    writePhysioDraft(user.id, saved, saved);
  };
  const suggested = suggestedTarget(experienceLevel, fitnessGoal);
  const [savedToast, setSavedToast] = useState(false);

  // The language can also be changed from the menu while this form is open. Follow it, or Save would undo it.
  useEffect(() => {
    setPreferredLanguage(user.preferredLanguage);
  }, [user.preferredLanguage]);

  // A focus area added or removed elsewhere while this form is open is followed too; choices made here stay.
  const seenFlagsRef = useRef(user.injuryFlags);
  useEffect(() => {
    const before = seenFlagsRef.current;
    const now = user.injuryFlags;
    seenFlagsRef.current = now;
    setInjuryFlags((prev) => [
      ...prev.filter((f) => now.includes(f) || !before.includes(f)),
      ...now.filter((f) => !before.includes(f) && !prev.includes(f)),
    ]);
  }, [user.injuryFlags]);

  // Each sore joint is saved the moment it is tapped, so leaving the screen can never lose it.
  // Saves go out one after the other, each with the latest choice, so quick taps cannot overwrite each other.
  const flagsRef = useRef(injuryFlags);
  flagsRef.current = injuryFlags;
  const flagSaveRef = useRef<Promise<void>>(Promise.resolve());
  const flagTapRef = useRef(0);
  const [flagState, setFlagState] = useState<"idle" | "saving" | "saved" | "failed">("idle");
  const applyFlag = (flag: string, on: boolean) => {
    const others = flagsRef.current.filter((f) => f !== flag);
    flagsRef.current = on ? [...others, flag] : others;
    setInjuryFlags(flagsRef.current);
  };
  const toggleInjury = (flag: string) => {
    const on = !flagsRef.current.includes(flag);
    const tap = ++flagTapRef.current;
    applyFlag(flag, on);
    setFlagState("saving");
    flagSaveRef.current = flagSaveRef.current.then(async () => {
      const res = await onUpdateProfile({ injuryFlags: flagsRef.current });
      if (!res.ok) {
        applyFlag(flag, !on);
        flagTapRef.current += 1; // a later save must not hide this message
        setFlagState("failed");
      } else if (flagTapRef.current === tap) {
        setFlagState("saved");
      }
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavedToast(false);
    const sentNote = noteEdited ? activePhysioNote : null;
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
      dailyTargetSets: toInt(targetSets),
      dailyTargetReps: toInt(targetReps),
      // Sent only when it was changed here, so saving the rest of the form can never overwrite the note.
      ...(sentNote !== null ? { activePhysioNote: sentNote } : {}),
      onboardingComplete: true,
    });
    if (res.ok) {
      // A blank name is not saved, so show the name that was kept.
      setFullName((name) => name.trim() || user.fullName);
      if (sentNote !== null) {
        const saved = res.user.activePhysioNote;
        if (noteRef.current === sentNote) resetNote(saved);
        else {
          // More was typed while this was being saved: keep it, as an edit of the note just saved.
          setNoteBase(saved);
          writePhysioDraft(user.id, saved, noteRef.current);
        }
      }
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 3000);
    }
  };

  const aiCallsLeft = quota
    ? Math.max(
        0,
        quota.limitLifetime !== null
          ? Math.min(quota.limitToday - quota.usedToday, quota.limitLifetime - quota.usedLifetime)
          : quota.limitToday - quota.usedToday
      )
    : null;

  return (
    <div className="max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-ink text-base font-medium text-white">
            {initialsOf(user.fullName)}
          </div>
          <div className="min-w-0 wrap-anywhere">
            <h1 className="page-title">{user.fullName}</h1>
            <p className="mt-1 text-[13px] text-ink-2">{user.email}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={requestTour} className="btn btn-secondary">
            Replay app walkthrough
          </button>
          <button
            type="button"
            onClick={() => void onSignOut()}
            disabled={busy}
            className="btn btn-secondary"
          >
            <LogOut className="text-ink-3" />
            Sign out
          </button>
        </div>
      </div>

      <AthleteSnapshot user={user} sessions={coach.sessions} stats={coach.stats} scans={coach.scans} onOpenScan={onOpenScan} />

      {quota && aiCallsLeft !== null ? (
        <section className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="section-title">AI calls</h2>
            <span className="meta">{aiCallsLeft} left</span>
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            Rep counting and spoken corrections are always free. Coach questions are limited each day and per account.
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-ink-3">Used today</dt>
              <dd className="figure mt-0.5 text-sm text-ink">
                {quota.usedToday} / {quota.limitToday}
              </dd>
            </div>
            {quota.limitLifetime !== null && (
              <div>
                <dt className="text-ink-3">Account total</dt>
                <dd className="figure mt-0.5 text-sm text-ink">
                  {quota.usedLifetime} / {quota.limitLifetime}
                </dd>
              </div>
            )}
            <div>
              <dt className="text-ink-3">On-device spotting</dt>
              <dd className="mt-0.5 text-sm font-medium text-ink">Unlimited</dd>
            </div>
          </dl>
        </section>
      ) : quotaUnavailable ? (
        <section className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="section-title">AI calls</h2>
            <span className="meta">AI balance unavailable</span>
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            Could not check your remaining AI calls just now. On-device rep counting and cues still work.
          </p>
        </section>
      ) : null}

      <form onSubmit={handleSave} className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left: who you are and how you train */}
        <div className="space-y-6 lg:col-span-7">
          <section className="card space-y-4 p-5">
            <h2 className="section-title">About you</h2>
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
            <details open={bodyOpen} onToggle={(e) => setBodyOpen(e.currentTarget.open)}>
              <summary className="cursor-pointer py-3 text-sm font-medium text-ink">Age, height and weight (optional)</summary>
              <div className="mt-3 grid grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="label" htmlFor="prof-age">
                  Age
                </label>
                <input
                  id="prof-age"
                  type="number"
                  inputMode="numeric"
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
                  inputMode="numeric"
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
                  inputMode="numeric"
                  value={weightKg}
                  onChange={(e) => setWeightKg(e.target.value)}
                  placeholder="e.g. 65"
                  className="field figure font-normal"
                />
              </div>
              </div>
            </details>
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
                  {GOAL_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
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
                <div className="seg flex w-full flex-wrap" role="group" aria-labelledby="prof-exp">
                  {(["beginner", "intermediate", "advanced"] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      aria-pressed={experienceLevel === lvl}
                      onClick={() => setExperienceLevel(lvl)}
                      className="flex-auto whitespace-nowrap"
                    >
                      {sentenceCase(lvl)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <details open={targetOpen} onToggle={(e) => setTargetOpen(e.currentTarget.open)}>
              <summary className="cursor-pointer py-3 text-sm font-medium text-ink">Set your own daily target (optional)</summary>
              <p className="mt-1 text-[13px] text-ink-2">
                Leave these empty to follow your level and goal: {suggested.sets} sets and {suggested.reps} reps a day.
              </p>
              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="label" htmlFor="prof-target-sets">
                    Sets a day
                  </label>
                  <input
                    id="prof-target-sets"
                    type="number"
                    inputMode="numeric"
                    value={targetSets}
                    onChange={(e) => setTargetSets(e.target.value)}
                    placeholder={String(suggested.sets)}
                    className="field figure font-normal"
                  />
                </div>
                <div className="space-y-1">
                  <label className="label" htmlFor="prof-target-reps">
                    Reps a day
                  </label>
                  <input
                    id="prof-target-reps"
                    type="number"
                    inputMode="numeric"
                    value={targetReps}
                    onChange={(e) => setTargetReps(e.target.value)}
                    placeholder={String(suggested.reps)}
                    className="field figure font-normal"
                  />
                </div>
              </div>
            </details>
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
                    {l.nativeName === l.name ? l.name : `${l.nativeName} (${l.name})`}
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
              <h2 className="section-title">Injured or sore joints</h2>
              <p className="text-[13px] text-ink-2">Tap any that hurt. Each tap is saved at once.</p>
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
            {flagState === "failed" ? (
              <p role="alert" className="text-[13px] text-bad">
                Could not save that change, so it was undone. Try again.
              </p>
            ) : (
              <p role="status" className="flex min-h-5 items-center gap-2 text-[13px] text-ink-2">
                {flagState === "saved" && <Check className="text-ok" />}
                {flagState === "saving" ? "Saving…" : flagState === "saved" ? "Saved" : ""}
              </p>
            )}
            <div className="space-y-1">
              <label className="label" htmlFor="prof-physio">
                Notes from your physio or doctor (optional)
              </label>
              <textarea
                id="prof-physio"
                rows={4}
                value={activePhysioNote}
                onChange={(e) => editNote(e.target.value)}
                aria-describedby="prof-physio-state"
                className="field"
              />
              <div id="prof-physio-state" className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
                {noteMovedOn ? (
                  <span>The saved note was changed elsewhere. Saving will replace it with this text.</span>
                ) : noteRestored && noteEdited ? (
                  <span>Your unsaved changes were kept.</span>
                ) : user.physioNoteUnreadable && !noteEdited ? (
                  <span>A note is saved but cannot be read right now. It is kept unless you write a new one.</span>
                ) : null}
                {noteEdited && (noteMovedOn || noteRestored) && (
                  <button type="button" onClick={() => resetNote(user.activePhysioNote)} className="btn btn-ghost btn-sm">
                    Use the saved note
                  </button>
                )}
              </div>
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
              Profile saved
            </span>
          )}
        </div>
      </form>

      <ActiveSessions />
    </div>
  );
}
