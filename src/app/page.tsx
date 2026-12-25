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
  const [languageCode, setLanguageCode] = useState<string>(DEFAULT_LANGUAGE_CODE);
  const [exercise, setExercise] = useState<ExerciseName>("Squat");

  const savedLanguage = user?.preferredLanguage ?? null;
  useEffect(() => {
    if (savedLanguage) setLanguageCode(savedLanguage);
  }, [savedLanguage]);

  const language = getLanguageByCode(languageCode);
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

  const handleLanguageChange = (code: string) => {
    setLanguageCode(code);
    if (user) void auth.updateProfile({ preferredLanguage: code });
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
          <p className="text-[13px] text-ink-2">Loading MudraCoach</p>
        </div>
      </div>
    );
  }

  // Signed-out OR onboarding pending -> Editorial Auth / Personalization Gate
  if (!user || !user.onboardingComplete) {
    return (
      <AuthGate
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

  const notice = auth.error ? ({ kind: "error", text: auth.error } as const) : coach.notice;
  const dismissNotice = () => {
    auth.clearError();
    coach.clearNotice();
  };

  return (
    <>
      <AppShell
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
        onRunPrismCheck={handleCheckForm}
      />
    </>
  );
}
