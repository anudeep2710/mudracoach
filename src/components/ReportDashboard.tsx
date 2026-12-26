"use client";

import React from "react";
import { Activity, AlertCircle, HeartPulse, Lightbulb, Salad, Stethoscope } from "lucide-react";
import { outOfRange, type LabResult, type ReportInsights, type Suggestion } from "@/lib/labInsights";

interface ReportDashboardProps {
  state: "loading" | "ready" | "unavailable";
  insights: ReportInsights | null;
  note: string | null;
  languageName: string;
}

const STATUS: Record<LabResult["status"], { label: string; className: string }> = {
  low: { label: "Low", className: "text-warn" },
  high: { label: "High", className: "text-warn" },
  normal: { label: "In range", className: "text-ok" },
  unknown: { label: "Range not read", className: "text-ink-3" },
};

function Stat({ value, label, tone }: { value: number; label: string; tone?: string }) {
  return (
    <div className="well px-4 py-3">
      <div className={`text-2xl font-medium tabular-nums ${tone ?? "text-ink"}`}>{value}</div>
      <div className="meta mt-0.5">{label}</div>
    </div>
  );
}

function SuggestionList({ title, icon, items }: { title: string; icon: React.ReactNode; items: Suggestion[] }) {
  if (items.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
        <span className="text-accent-ink">{icon}</span>
        {title}
      </h3>
      <ul className="divide-y divide-line border-y border-line">
        {items.map((item, idx) => (
          <li key={idx} className="native py-2.5 text-sm text-ink">
            {item.text}
            {item.basedOn && <span className="meta mt-0.5 block">Based on: {item.basedOn}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ResultRow({ result }: { result: LabResult }) {
  const status = STATUS[result.status];
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2">
      <span className="min-w-0 break-words text-sm text-ink">{result.test}</span>
      <span className="flex items-baseline gap-3 text-sm">
        <span className="tabular-nums text-ink">
          {result.value}
          {result.unit && <span className="text-ink-3"> {result.unit}</span>}
        </span>
        {result.range && <span className="meta">range {result.range}</span>}
        <span className={`text-[13px] font-medium ${status.className}`}>{status.label}</span>
      </span>
    </li>
  );
}

/** Checked results and suggestions for a scanned lab report. */
export default function ReportDashboard({ state, insights, note, languageName }: ReportDashboardProps) {
  if (state === "loading") {
    return (
      <p role="status" className="well px-4 py-3 text-[13px] text-ink-2">
        Checking the results and preparing your suggestions. This takes about 15 seconds.
      </p>
    );
  }
  if (state === "unavailable" || !insights) {
    return (
      <p role="status" className="well px-4 py-3 text-[13px] text-ink-2">
        Results and suggestions are not available for this scan. {note}
      </p>
    );
  }

  const flagged = outOfRange(insights.results);
  const inRange = insights.results.filter((r) => r.status === "normal").length;
  const unread = insights.results.filter((r) => r.status === "unknown").length;
  const hasSuggestions = insights.improve.length + insights.exercises.length + insights.tips.length > 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat value={insights.results.length} label="Results checked" />
        <Stat value={flagged.length} label="Outside range" tone={flagged.length ? "text-warn" : undefined} />
        <Stat value={inRange} label="In range" tone="text-ok" />
        <Stat value={unread} label="Range not read" />
      </div>

      {insights.summary && <p className="native text-sm text-ink">{insights.summary}</p>}

      <section className="space-y-2">
        <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
          <AlertCircle className="text-warn" />
          Outside the printed range
        </h3>
        {flagged.length === 0 ? (
          <p className="text-[13px] text-ink-2">No result that could be checked is outside its printed range.</p>
        ) : (
          <ul className="divide-y divide-line border-y border-line">
            {flagged.map((r, idx) => (
              <ResultRow key={idx} result={r} />
            ))}
          </ul>
        )}
      </section>

      {hasSuggestions ? (
        <>
          <SuggestionList title="Improve your health" icon={<Salad />} items={insights.improve} />
          <SuggestionList title="Exercises for you" icon={<Activity />} items={insights.exercises} />
          <SuggestionList title="Health tips" icon={<Lightbulb />} items={insights.tips} />
          {insights.askDoctor.length > 0 && (
            <section className="space-y-2">
              <h3 className="flex items-center gap-2 text-sm font-medium text-ink">
                <span className="text-accent-ink">
                  <Stethoscope />
                </span>
                Ask your doctor
              </h3>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink-2">
                {insights.askDoctor.map((q, idx) => (
                  <li key={idx} className="native">
                    {q}
                  </li>
                ))}
              </ul>
            </section>
          )}
          <p className="meta">Suggestions are written in {languageName}.</p>
        </>
      ) : (
        note && <p className="well px-4 py-3 text-[13px] text-ink-2">{note}</p>
      )}

      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-ink">
          All {insights.results.length} checked results
        </summary>
        <ul className="mt-2 divide-y divide-line border-y border-line">
          {insights.results.map((r, idx) => (
            <ResultRow key={idx} result={r} />
          ))}
        </ul>
        {insights.droppedRows > 0 && (
          <p className="meta mt-2">
            {insights.droppedRows} more {insights.droppedRows === 1 ? "row was" : "rows were"} left out because{" "}
            {insights.droppedRows === 1 ? "it has" : "they have"} no number or could not be matched to the report.
          </p>
        )}
      </details>

      <p className="well flex items-start gap-2 px-4 py-3 text-[13px] text-ink-2">
        <HeartPulse className="mt-0.5 shrink-0 text-ink-3" />
        <span>
          Low, High and In range come from the ranges printed on your report. Outside a range is not always a
          problem. This is general fitness and food
          guidance, not a diagnosis. Discuss your results with your doctor before changing treatment.
        </span>
      </p>
    </div>
  );
}
