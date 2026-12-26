"use client";

import React, { useCallback, useEffect, useState } from "react";
import AppShell, { type AppTab } from "@/components/AppShell";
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
import { DEFAULT_LANGUAGE_CODE, getLanguageByCode } from "@/lib/languages";
import type { ExerciseName } from "@/lib/pose/rules";
import type { PoseTelemetry } from "@/lib/pose/telemetry";

const NO_FLAGS: readonly string[] = [];

export default function HomePage() {
  const auth = useAuth();
  const { user, loading } = auth;

  const [activeTab, setActiveTab] = useState<AppTab>("spotter");
  const [signedOutView, setSignedOutView] = useState<"landing" | "signup" | "signin">("landing");
  const [languageError, setLanguageError] = useState<string | null>(null);
  const [exercise, setExercise] = useState<ExerciseName>("Squat");

  const language = getLanguageByCode(user?.preferredLanguage ?? DEFAULT_LANGUAGE_CODE);
  const coach = useCoach({ user, language, exercise, updateProfile: auth.updateProfile });
  const { evaluateForm, trackPose } = coach;

  const handleSustainedDrift = useCallback(
    (pose: PoseTelemetry) => {
      void evaluateForm({ pose, autoSpeak: true });
    },
    [evaluateForm]
  );

  const engine = usePoseEngine({
    exercise,
    injuryFlags: user?.injuryFlags ?? NO_FLAGS,
    onSustainedDrift: handleSustainedDrift,
  });

  const { telemetry, getSnapshot } = engine;
  useEffect(() => {
    trackPose(telemetry);
  }, [telemetry, trackPose]);

  const handleLanguageChange = async (code: string) => {
    if (!user || auth.busy || code === language.code) return;
    setLanguageError(null);
    const result = await auth.updateProfile({ preferredLanguage: code });
    if (!result.ok) setLanguageError("Could not save your language. Try again.");
  };

  const { stopCamera } = engine;
  useEffect(() => {
    if (activeTab !== "spotter" || !user) stopCamera();
  }, [activeTab, stopCamera, user]);

  // An expired or revoked session lands on the sign-in form, with the reason shown there.
  const { sessionExpired } = auth;
  useEffect(() => {
    if (sessionExpired) setSignedOutView("signin");
  }, [sessionExpired]);

  const handleCheckForm = useCallback(() => {
    void evaluateForm({ pose: getSnapshot(), autoSpeak: true });
  }, [evaluateForm, getSnapshot]);

  // Initial session hydration spinner
  if (loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-page">
        <div className="flex flex-col items-center gap-3">
          <Mark size={32} />
          <p role="status" className="text-[13px] text-ink-2">Loading MudraCoach…</p>
        </div>
      </div>
    );
  }

  // Signed-out -> Editorial Landing Page first, transitioning to Sign Up / Sign In on click
  if (!user) {
    if (signedOutView === "landing") {
      return (
        <LandingPage
          onStartSignUp={() => {
            auth.clearError();
            setSignedOutView("signup");
          }}
          onStartSignIn={() => {
            auth.clearError();
            setSignedOutView("signin");
          }}
        />
      );
    }

    return (
      <AuthGate
        key={signedOutView}
        user={null}
        busy={auth.busy}
        error={auth.error}
        initialTab={signedOutView}
        onBackToLanding={() => {
          auth.clearError();
          setSignedOutView("landing");
        }}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onUpdateProfile={auth.updateProfile}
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
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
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
      onTabChange={setActiveTab}
      language={language}
      onLanguageChange={handleLanguageChange}
      user={user}
      notice={notice}
      onDismissNotice={dismissNotice}
    >
      {activeTab === "spotter" && (
        <SpotterWorkspace
          user={user}
          language={language}
          exercise={exercise}
          onExerciseChange={setExercise}
          engine={engine}
          coach={coach}
          onCheckForm={handleCheckForm}
        />
      )}

      {activeTab === "chart" && (
        <ChartWorkspace
          language={language}
          coach={coach}
          activePhysioNote={user.activePhysioNote}
          onSyncNoteToProfile={auth.updateProfile}
        />
      )}

      {activeTab === "log" && <LogWorkspace language={language} coach={coach} />}

      {activeTab === "profile" && (
        <ProfileWorkspace
          user={user}
          busy={auth.busy}
          onUpdateProfile={auth.updateProfile}
          onUpgradeGuest={auth.signUp}
          onSignOut={async () => {
            await auth.signOut();
            setSignedOutView("landing");
          }}
        />
      )}
    </AppShell>
  );
}
