"use client";

import React, { useMemo } from "react";
import { Target } from "lucide-react";
import UiText from "@/components/UiText";
import { dailyTarget, targetProgress, type TargetProfile } from "@/lib/dailyTarget";

/** Today's sets and reps against the daily target. The same line on Profile, Spotter and the Training log. */
export default function DailyTargetBar({
  user,
  sessions,
  framed = true,
  code = "en-IN",
}: {
  user: TargetProfile;
  sessions: { reps: number; createdAt: string }[];
  /** False inside another card. */
  framed?: boolean;
  /** The language of the title. English where the rest of the screen is English. */
  code?: string;
}) {
  const progress = useMemo(() => targetProgress(dailyTarget(user), sessions), [user, sessions]);
  return (
    <section aria-label="Today's target" className={framed ? "card space-y-2 px-4 py-3" : "space-y-2"}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="section-title flex items-center gap-2">
          <Target className="text-ink-3" />
          <UiText k="todays_target" code={code} />
        </h2>
        <p className="text-[13px] text-ink-2">
          <span className="figure text-ink">
            {progress.setsDone} / {progress.sets}
          </span>{" "}
          sets{" · "}
          <span className="figure text-ink">
            {progress.repsDone} / {progress.reps}
          </span>{" "}
          reps
          {progress.complete && " · Done for today"}
        </p>
      </div>
      <div
        role="progressbar"
        aria-label="Progress towards today's target"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
        className="h-2 overflow-hidden rounded-full bg-raised"
      >
        <div className="h-full rounded-full bg-ok" style={{ width: `${progress.percent}%` }} />
      </div>
    </section>
  );
}
