"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AppShell from "@/components/AppShell";
import AuthGate from "@/components/AuthGate";
import ChartWorkspace from "@/components/ChartWorkspace";
import LandingPage from "@/components/LandingPage";
import LogWorkspace from "@/components/LogWorkspace";
import { Mark } from "@/components/Mark";
import ProfileWorkspace from "@/components/ProfileWorkspace";
import SpotterWorkspace from "@/components/SpotterWorkspace";
import { useAuth } from "@/hooks/useAuth";
import { useCoach } from "@/hooks/useCoach";
import { usePoseEngine } from "@/hooks/usePoseEngine";
import { exerciseFromParam, keepScreen, screenHref, tabFromParam, type AppTab } from "@/lib/deepLink";
import { lastExercise, rememberExercise } from "@/lib/lastExercise";
import { DEFAULT_LANGUAGE_CODE, getLanguageByCode } from "@/lib/languages";
import type { ExerciseName } from "@/lib/pose/rules";
import { playRepChime, primeSound, repSoundEnabled, setRepSoundEnabled } from "@/lib/sound";

const NO_FLAGS: readonly string[] = [];

type SignedOutView = "landing" | "signup" | "signin";

/** The signed-out view comes from the URL: "/" is the landing page, "/?auth=signin" and "/?auth=signup" the forms. */
function viewFromParam(value: string | null): SignedOutView {
  if (value === "signin" || value === "login") return "signin";
  if (value === "signup" || value === "register") return "signup";
  return "landing";
}

/** Only a plain same-site path is accepted as a post-sign-in destination (never "//host" or a full URL). */
function safeNextPath(value: string | null): string | null {
  return value && /^\/[a-z0-9\-_/]*$/i.test(value) && !value.startsWith("//") && value !== "/" ? value : null;
}

function LoadingScreen() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-page">
      <div className="flex flex-col items-center gap-3">
        <Mark size={32} />
        <p role="status" className="text-[13px] text-ink-2">Loading MudraCoach…</p>
      </div>
    </div>
  );
}

export default function HomePage() {
  // useSearchParams needs a Suspense boundary so the page can still be prerendered.
  return (
    <Suspense fallback={<LoadingScreen />}>
      <Home />
    </Suspense>
  );
}

function Home() {
  const auth = useAuth();
  const { user, loading } = auth;
  const router = useRouter();
  const searchParams = useSearchParams();
  const authParam = searchParams.get("auth");
  const signedOutView = viewFromParam(authParam);
  const nextPath = safeNextPath(searchParams.get("next"));

  // The address decides which screen is open, so links and the browser's back and forward buttons just work.
  const activeTab = tabFromParam(searchParams.get("tab"));
  // Other tabs do not name a movement: they keep the last one, so coming back to Spotter finds it again.
  const lastExerciseRef = useRef<ExerciseName>("Squat");
  if (activeTab === "spotter") lastExerciseRef.current = exerciseFromParam(searchParams.get("exercise")) ?? "Squat";
  const exercise = lastExerciseRef.current;
  const goTo = useCallback((tab: AppTab, movement: ExerciseName = lastExerciseRef.current) => {
    const href = screenHref(tab, movement);
    if (tab === "spotter") rememberExercise(movement);
    // pushState, which Next keeps in step with useSearchParams, changes the screen without a server request.
    if (href !== window.location.pathname + window.location.search) window.history.pushState(null, "", href);
    window.scrollTo(0, 0);
  }, []);
  const [languageError, setLanguageError] = useState<string | null>(null);

  /** A language just picked and not saved yet. */
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  const languageChangeRef = useRef(0);
  const languageSavesRef = useRef(0);
  const language = getLanguageByCode(chosenLanguage ?? user?.preferredLanguage ?? DEFAULT_LANGUAGE_CODE);
  const coach = useCoach({
    user,
    language,
    exercise,
    updateProfile: auth.updateProfile,
    onUsageChanged: auth.refreshQuota,
  });
  const { evaluateForm, correctForm, trackPose, stopAutoCue, clearAutoCue, prepareWarnings, finishSet, sayRep } = coach;

  // The rep sound: on until the user turns it off, remembered on this device.
  const [repSound, setRepSound] = useState(true);
  const repSoundRef = useRef(true);
  useEffect(() => {
    const on = repSoundEnabled();
    repSoundRef.current = on;
    setRepSound(on);
  }, []);
  const toggleRepSound = useCallback(() => {
    const on = !repSoundRef.current;
    repSoundRef.current = on;
    setRepSound(on);
    setRepSoundEnabled(on);
    // Turning it on plays the sound once, so the user hears what a counted rep will sound like.
    if (on) playRepChime();
  }, []);
  // The number is said aloud; the chime stands in for it above 20, or while something else is being said.
  const handleRep = useCallback(
    (reps: number) => {
      if (repSoundRef.current && !sayRep(reps, playRepChime)) playRepChime();
    },
    [sayRep]
  );

  const engine = usePoseEngine({
    exercise,
    injuryFlags: user?.injuryFlags ?? NO_FLAGS,
    // Spoken at once, from a recording when there is one.
    onSustainedDrift: correctForm,
    onRep: handleRep,
    // Form is good again: the correction leaves the screen. Its sentence is heard to the end.
    onRecovered: clearAutoCue,
  });

  const { telemetry, getSnapshot } = engine;
  useEffect(() => {
    trackPose(telemetry);
  }, [telemetry, trackPose]);

  const savedLanguage = user?.preferredLanguage;
  useEffect(() => {
    // An older save that lands while a newer one is on its way must not bring the old language back.
    setChosenLanguage((chosen) => (chosen === savedLanguage || languageSavesRef.current === 0 ? null : chosen));
  }, [savedLanguage]);

  // The choice applies at once, also in the middle of a set, and is saved behind it.
  const handleLanguageChange = async (code: string) => {
    if (!user || code === language.code) return;
    setLanguageError(null);
    setChosenLanguage(code);
    const change = ++languageChangeRef.current;
    languageSavesRef.current += 1;
    const result = await auth.updateProfile({ preferredLanguage: code });
    languageSavesRef.current -= 1;
    if (languageChangeRef.current !== change) return; // a later choice has taken over
    if (result.ok) return; // the choice is let go once the account shows it (see below)
    setChosenLanguage(null);
    setLanguageError("Could not save your language. Try again.");
  };

  const { stopCamera, resetCounter } = engine;
  // Groq writes the warnings while the user gets into position, and again for a new exercise or language.
  const languageCode = language.code;
  useEffect(() => {
    if (engine.camera === "on") void prepareWarnings(exercise, languageCode);
  }, [engine.camera, exercise, languageCode, prepareWarnings]);
  // Stopping the camera ends the set. A set that was saved has been summed up already.
  useEffect(() => {
    if (engine.camera === "off" && activeTab === "spotter") void finishSet();
  }, [engine.camera, activeTab, finishSet]);
  // Without the camera there is nothing to correct.
  useEffect(() => {
    if (engine.camera === "on") return;
    stopAutoCue();
    clearAutoCue();
  }, [engine.camera, exercise, stopAutoCue, clearAutoCue]);
  useEffect(() => {
    if (activeTab !== "spotter" || !user) stopCamera();
  }, [activeTab, stopCamera, user]);

  // Reset on-device rep counter whenever the signed-in account changes.
  const currentUserId = user?.id ?? null;
  useEffect(() => {
    resetCounter();
  }, [currentUserId, resetCounter]);

  // An expired or revoked session lands on the sign-in form, with the reason shown there.
  const { sessionExpired } = auth;
  useEffect(() => {
    if (!sessionExpired || signedOutView === "signin") return;
    router.replace(`/?${keepScreen(searchParams, new URLSearchParams({ auth: "signin" }))}`, { scroll: false });
  }, [sessionExpired, signedOutView, searchParams, router]);

  // Signed in: the auth query has done its job. Continue to the page that asked for sign-in, or tidy the URL.
  const signedIn = user !== null;
  useEffect(() => {
    if (!signedIn) return;
    if (nextPath) router.replace(nextPath);
    else if (authParam !== null) {
      const screen = keepScreen(searchParams);
      router.replace(screen.size > 0 ? `/?${screen}` : "/", { scroll: false });
    }
  }, [signedIn, nextPath, authParam, searchParams, router]);

  // A new visit opens on the movement chosen last, unless the address names one. Once per page load.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!signedIn || nextPath || authParam !== null || restoredRef.current) return;
    restoredRef.current = true;
    const saved = lastExercise();
    if (!saved || searchParams.get("exercise")) return;
    if (activeTab !== "spotter") lastExerciseRef.current = saved;
    else if (saved !== lastExerciseRef.current) window.history.replaceState(null, "", screenHref("spotter", saved));
  }, [signedIn, nextPath, authParam, searchParams, activeTab]);

  // Opening Profile, by tap, link or back button, re-reads the account.
  const { refresh } = auth;
  useEffect(() => {
    if (activeTab === "profile" && currentUserId) void refresh();
  }, [activeTab, currentUserId, refresh]);

  // Set-up is a long page. When it finishes, the app opens at its top, not where set-up was scrolled to.
  const settingUp = user !== null && !user.onboardingComplete;
  const wasSettingUpRef = useRef(false);
  useEffect(() => {
    if (wasSettingUpRef.current && !settingUp) window.scrollTo(0, 0);
    wasSettingUpRef.current = settingUp;
  }, [settingUp]);

  const { clearError } = auth;
  const showSignedOutView = useCallback(
    (view: SignedOutView, mode: "push" | "replace" = "push") => {
      clearError();
      const query = keepScreen(searchParams);
      if (view !== "landing") {
        query.set("auth", view);
        if (nextPath) query.set("next", nextPath);
      }
      const href = query.size > 0 ? `/?${query.toString()}` : "/";
      if (mode === "replace") router.replace(href, { scroll: false });
      else router.push(href, { scroll: false });
    },
    [clearError, nextPath, searchParams, router]
  );

  const handleCheckForm = useCallback(() => {
    void evaluateForm({ pose: getSnapshot(), autoSpeak: true });
  }, [evaluateForm, getSnapshot]);

  // Initial session hydration spinner
  // Also shown while a signed-in user is being sent on to the page that asked for sign-in.
  if (loading || (user && nextPath)) return <LoadingScreen />;

  // Signed out -> the landing page, which carries the sign-up / sign-in form in its hero
  if (!user) {
    return (
      <LandingPage
        mode={signedOutView === "signin" ? "signin" : "signup"}
        authRequested={signedOutView !== "landing"}
        onModeChange={showSignedOutView}
        busy={auth.busy}
        error={auth.error}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onClearError={auth.clearError}
      />
    );
  }

  // Signed-in user who has not yet completed 2-step personalization onboarding
  if (!user.onboardingComplete) {
    return (
      <AuthGate
        key={user.id}
        user={user}
        busy={auth.busy}
        error={auth.error}
        onUpdateProfile={auth.updateProfile}
        onClearError={auth.clearError}
      />
    );
  }

  const accountError = languageError ?? auth.error;
  const notice = accountError ? ({ kind: "error", text: accountError } as const) : coach.notice;
  const dismissNotice = () => {
    setLanguageError(null);
    auth.clearError();
    coach.clearNotice();
  };

  return (
    <AppShell
      key={user.id}
      activeTab={activeTab}
      onTabChange={goTo}
      exercise={exercise}
      onOpenExercise={(movement) => goTo("spotter", movement)}
      repSound={repSound}
      onToggleRepSound={toggleRepSound}
      language={language}
      onLanguageChange={handleLanguageChange}
      user={user}
      quota={auth.quota}
      notice={notice}
      onDismissNotice={dismissNotice}
    >
      {activeTab === "spotter" && (
        <SpotterWorkspace
          user={user}
          quota={auth.quota}
          language={language}
          onLanguageChange={(code) => void handleLanguageChange(code)}
          exercise={exercise}
          onExerciseChange={(movement) => goTo("spotter", movement)}
          engine={engine}
          coach={coach}
          onCheckForm={handleCheckForm}
          repSound={repSound}
          onToggleRepSound={toggleRepSound}
          onStartCamera={() => {
            // Starting the camera is a tap, which is what lets the browser play the rep sound later.
            if (repSoundRef.current) primeSound();
            void engine.startCamera();
          }}
          onOpenScan={(scan) => {
            coach.openScan(scan);
            goTo("chart");
          }}
        />
      )}

      {activeTab === "chart" && (
        <ChartWorkspace
          language={language}
          quota={auth.quota}
          coach={coach}
          activePhysioNote={user.activePhysioNote}
          noteUnreadable={user.physioNoteUnreadable === true}
          onSyncNoteToProfile={auth.updateProfile}
          injuryFlags={user.injuryFlags}
        />
      )}

      {activeTab === "log" && <LogWorkspace user={user} language={language} coach={coach} onUpdateProfile={auth.updateProfile} />}

      {activeTab === "profile" && (
        <ProfileWorkspace
          user={user}
          coach={coach}
          onOpenScan={(scan) => {
            coach.openScan(scan);
            goTo("chart");
          }}
          quota={auth.quota}
          quotaUnavailable={auth.quotaUnavailable}
          busy={auth.busy}
          onUpdateProfile={auth.updateProfile}
          onSignOut={async () => {
            // The next person to sign in on this device starts on the first screen, not on this one's Profile.
            if (await auth.signOut()) router.replace("/", { scroll: false });
          }}
        />
      )}
    </AppShell>
  );
}
