"use client";

import React, { useCallback, useEffect, useState } from "react";
import AppShell, { type AppTab } from "@/components/AppShell";
import AuthGate from "@/components/AuthGate";
import ChartWorkspace from "@/components/ChartWorkspace";
import JudgeDrawer from "@/components/JudgeDrawer";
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
  const [judgeDrawerOpen, setJudgeDrawerOpen] = useState(false);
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

  const canCheckForm = engine.source === "demo" || (telemetry.source === "live" && telemetry.tracked);

  const handleDiagnosticsCheck = () => {
    if (canCheckForm) void evaluateForm({ pose: getSnapshot(), autoSpeak: false });
  };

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

  // Signed-out OR onboarding pending -> Editorial Auth / Personalization Gate
  if (!user || (!user.isGuest && !user.onboardingComplete)) {
    return (
      <AuthGate
        key={user?.id ?? "signed-out"}
        user={user}
        busy={auth.busy}
        error={auth.error}
        onSignIn={auth.signIn}
        onSignUp={auth.signUp}
        onGuest={auth.continueAsGuest}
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
    <>
      <AppShell
        key={user.id}
        activeTab={activeTab}
        onTabChange={setActiveTab}
        language={language}
        onLanguageChange={handleLanguageChange}
        user={user}
        liveProductCount={coach.liveCount}
        onOpenJudgeDrawer={() => setJudgeDrawerOpen(true)}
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
            onSignOut={auth.signOut}
          />
        )}
      </AppShell>

      <JudgeDrawer
        open={judgeDrawerOpen}
        onClose={() => setJudgeDrawerOpen(false)}
        prism={coach.prism}
        products={coach.products}
        health={coach.health}
        isEvaluating={coach.busy.evaluating}
        canCheckForm={canCheckForm}
        samplePose={engine.source === "demo"}
        onRunPrismCheck={handleDiagnosticsCheck}
      />
    </>
  );
}
