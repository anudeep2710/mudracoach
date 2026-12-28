"use client";

import React, { useMemo } from "react";
import { FileText } from "lucide-react";
import { formatDate } from "@/lib/format";
import { latestReport } from "@/lib/latestReport";
import { isMisread, MISREAD_SENTENCE, unreadSentence } from "@/lib/labInsights";
import type { DocumentScan, WorkoutSession } from "@/lib/types";
import WeekCard from "@/components/WeekCard";

interface TodayPanelProps {
  sessions: WorkoutSession[];
  scans: DocumentScan[];
  /** Opens a saved scan on the Scan tab. */
  onOpenScan: (scan: DocumentScan) => void;
}

/**
 * What changed for this user: their training week and what their latest report flagged.
 * Everything here is worked out from rows the account already has. No AI call, no outside request.
 */
export default function TodayPanel({ sessions, scans, onOpenScan }: TodayPanelProps) {
  // The newest saved lab report and its out-of-range results.
  const report = useMemo(() => latestReport(scans), [scans]);
  const insights = report?.scan.insights;
  // Anything not read or not checked is said here, so an empty list never passes for a clean report.
  const noRange = insights?.results.filter((r) => r.status === "unknown" && !isMisread(r)).length ?? 0;
  const warnings = [
    insights ? unreadSentence(insights) : "",
    insights?.results.some(isMisread) ? MISREAD_SENTENCE : "",
    noRange > 0 ? `${noRange} ${noRange === 1 ? "result has" : "results have"} no range we could check. Check the paper.` : "",
  ].filter(Boolean);

  return (
    <section aria-label="Today" className="grid gap-4 md:grid-cols-2">
      <WeekCard sessions={sessions} />

      <div className="card space-y-3 p-4 sm:p-5">
        <h2 className="section-title flex items-center gap-2">
          <FileText className="text-ink-3" />
          From your last report
        </h2>
        {report ? (
          <>
            {report.flagged.length === 0 ? (
              warnings.length === 0 && (
                <p className="text-sm text-ink">No Low or High was found in this report. Check the paper and ask your doctor.</p>
              )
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
            {warnings.map((line) => (
              <p key={line} className="break-words text-[13px] font-medium text-ink">
                {line}
              </p>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-2">
              <span className="min-w-0 truncate">
                {report.flagged.length > 3 && `+${report.flagged.length - 3} more · `}
                {formatDate(report.scan.createdAt)}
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
