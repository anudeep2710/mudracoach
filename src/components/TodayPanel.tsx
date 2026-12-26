"use client";

import React, { useMemo } from "react";
import { CalendarCheck, FileText, Flame } from "lucide-react";
import { insightsFromRecord, outOfRange } from "@/lib/labInsights";
import type { DocumentScan, WorkoutSession } from "@/lib/types";
import { weekStats } from "@/lib/weekStats";

interface TodayPanelProps {
  sessions: WorkoutSession[];
  scans: DocumentScan[];
  /** Opens a saved scan on the Scan tab. */
  onOpenScan: (scan: DocumentScan) => void;
}

const DAY_LABELS = ["M", "T", "W", "T", "F", "S", "S"];

/**
 * What changed for this user: their training week and what their latest report flagged.
 * Everything here is worked out from rows the account already has. No AI call, no outside request.
 */
export default function TodayPanel({ sessions, scans, onOpenScan }: TodayPanelProps) {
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

  // The newest saved lab report and its out-of-range results.
  const report = useMemo(() => {
    for (const scan of scans) {
      const insights = scan.insights ?? insightsFromRecord(scan.redFlags, scan.guidance);
      if (!insights) continue;
      return { scan, flagged: outOfRange(insights.results) };
    }
    return null;
  }, [scans]);

  const change = week.repsThisWeek - week.repsLastWeek;
  const weekLine = week.empty
    ? "Save your first set to start your week."
    : week.repsLastWeek === 0
    ? `${week.repsThisWeek} reps this week`
    : `${week.repsThisWeek} reps this week, ${change === 0 ? "same as" : `${Math.abs(change)} ${change > 0 ? "more" : "fewer"} than`} last week`;

  return (
    <section aria-label="Today" className="grid gap-4 md:grid-cols-2">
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

      <div className="card space-y-3 p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <FileText className="text-ink-3" />
          From your last report
        </h2>
        {report ? (
          <>
            {report.flagged.length === 0 ? (
              <p className="text-sm text-ink">Every checked result was inside its printed range.</p>
            ) : (
              <ul className="space-y-1.5">
                {report.flagged.slice(0, 3).map((r, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate text-ink">{r.test}</span>
                    <span className="shrink-0 tabular-nums text-ink-2">
                      {r.value}
                      {r.unit && ` ${r.unit}`}
                      <span className="ml-2 inline-flex items-center gap-1 font-medium text-ink">
                        <span className="h-1.5 w-1.5 rounded-full bg-warn-fill" aria-hidden="true" />
                        {r.status === "low" ? "Low" : "High"}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
              <span className="min-w-0 truncate">
                {report.flagged.length > 3 && `+${report.flagged.length - 3} more · `}
                {new Date(report.scan.createdAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
              </span>
              <button type="button" onClick={() => onOpenScan(report.scan)} className="btn btn-secondary btn-sm">
                Open report
              </button>
            </div>
          </>
        ) : (
          <p className="text-[13px] text-ink-2">
            No blood report yet. Scan one on the Scan tab to see what to watch here.
          </p>
        )}
      </div>
    </section>
  );
}
