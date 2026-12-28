"use client";

import React, { useMemo } from "react";
import DailyTargetBar from "@/components/DailyTargetBar";
import { formatDate } from "@/lib/format";
import { latestReport } from "@/lib/latestReport";
import type { DocumentScan, SessionStats, UserProfile, WorkoutSession } from "@/lib/types";
import { weekStats } from "@/lib/weekStats";

interface AthleteSnapshotProps {
  user: UserProfile;
  sessions: WorkoutSession[];
  stats: SessionStats | null;
  scans: DocumentScan[];
  onOpenScan: (scan: DocumentScan) => void;
}

/** Where the user stands now, from the same live lists the other tabs change. No AI call. */
export default function AthleteSnapshot({ user, sessions, stats, scans, onOpenScan }: AthleteSnapshotProps) {
  const week = useMemo(() => weekStats(sessions), [sessions]);
  const report = useMemo(() => latestReport(scans), [scans]);
  const form = stats?.avgFormScore ?? null;

  const facts = [
    { label: "Current streak", value: `${week.streakDays} ${week.streakDays === 1 ? "day" : "days"}` },
    { label: "Trained this week", value: `${week.daysThisWeek} of 7 days` },
    { label: "Average form", value: form !== null ? `${Math.round(form)}%` : "—" },
  ];

  return (
    <section aria-label="Athlete snapshot" className="card space-y-4 p-5">
      <DailyTargetBar user={user} sessions={sessions} framed={false} />
      <dl className="grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-3">
        {facts.map((f) => (
          <div key={f.label}>
            <dt className="text-[13px] text-ink-2">{f.label}</dt>
            <dd className="figure mt-1 text-lg text-ink">{f.value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <p className="min-w-0 text-[13px] text-ink-2">
          {report ? (
            <>
              Latest blood report, {formatDate(report.scan.createdAt)}:{" "}
              <span className="font-medium text-ink">
                {report.flagged.length === 0
                  ? "no Low or High found, check the paper"
                  : `${report.flagged.length} outside range`}
              </span>
              {report.flagged.length > 0 &&
                ` (${report.flagged
                  .slice(0, 3)
                  .map((r) => `${r.test} ${r.status === "low" ? "low" : "high"}`)
                  .join(", ")}${report.flagged.length > 3 ? " and more" : ""})`}
            </>
          ) : (
            "No blood report yet. Scan one on the Scan tab to see it here."
          )}
        </p>
        {report && (
          <button type="button" onClick={() => onOpenScan(report.scan)} className="btn btn-secondary btn-sm">
            Open report
          </button>
        )}
      </div>
    </section>
  );
}
