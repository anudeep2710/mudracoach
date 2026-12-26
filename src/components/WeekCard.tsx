"use client";

import React, { useMemo } from "react";
import { CalendarCheck, Flame } from "lucide-react";
import { weekStats } from "@/lib/weekStats";

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * The user's training week: which days have a saved set, the run of days in a row, and reps against
 * last week. Worked out from saved sets alone. Shown on Spotter (inside the Today panel) and on the
 * Training log.
 */
export default function WeekCard({ sessions }: { sessions: { reps: number; createdAt: string }[] }) {
  const now = useMemo(() => new Date(), []);
  const week = useMemo(() => weekStats(sessions, now), [sessions, now]);

  // Which days of this week (Monday first) have a saved workout.
  const trainedDays = useMemo(() => {
    const todayIndex = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - todayIndex).getTime();
    const hit = new Array<boolean>(7).fill(false);
    for (const s of sessions) {
      const at = new Date(s.createdAt);
      const day = new Date(at.getFullYear(), at.getMonth(), at.getDate()).getTime();
      const index = Math.round((day - monday) / 86_400_000);
      if (index >= 0 && index < 7) hit[index] = true;
    }
    return { hit, todayIndex };
  }, [sessions, now]);

  const change = week.repsThisWeek - week.repsLastWeek;
  const weekLine = week.empty
    ? "Save your first set to start your week."
    : week.repsLastWeek === 0
    ? `${week.repsThisWeek} reps this week`
    : `${week.repsThisWeek} reps this week, ${change === 0 ? "same as" : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than`} last week`;

  return (
    <div className="card space-y-3 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="section-title flex items-center gap-2">
          <CalendarCheck className="text-ink-3" />
          Your week
        </h2>
        {week.streakDays > 1 && (
          <span className="inline-flex items-center gap-1 text-[13px] font-medium text-ink">
            <Flame className="text-warn-fill" />
            {week.streakDays} days in a row
          </span>
        )}
      </div>
      <ol className="flex gap-1.5" aria-label={`${week.daysThisWeek} of 7 days trained this week`}>
        {DAY_LABELS.map((label, i) => {
          const done = trainedDays.hit[i];
          const today = i === trainedDays.todayIndex;
          return (
            <li
              key={i}
              aria-hidden="true"
              className={`flex h-9 flex-1 items-center justify-center rounded-md text-[13px] font-medium ${
                done ? "bg-ok text-white" : "bg-raised text-ink-3"
              } ${today ? "ring-2 ring-line-strong ring-offset-2 ring-offset-surface" : ""}`}
            >
              {label}
            </li>
          );
        })}
      </ol>
      <p className="text-[13px] text-ink-2">
        <span className="font-medium text-ink">
          {week.daysThisWeek} {week.daysThisWeek === 1 ? "day" : "days"} trained
        </span>
        {" · "}
        {weekLine}
      </p>
    </div>
  );
}
