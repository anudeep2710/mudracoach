"use client";

import React, { useState } from "react";
import { Activity, HeartPulse, Lightbulb, Salad, Stethoscope } from "lucide-react";
import { outOfRange, rangeBounds, type LabResult, type ReportInsights, type Suggestion } from "@/lib/labInsights";

interface ReportDashboardProps {
  state: "loading" | "ready" | "unavailable";
  insights: ReportInsights | null;
  note: string | null;
  languageName: string;
  /** True for an older saved scan that kept only its out-of-range results: totals are not shown. */
  partial?: boolean;
}

// Status is carried by a dot plus a word, never by colour alone. Text stays in the text inks.
const STATUS: Record<LabResult["status"], { label: string; dot: string }> = {
  low: { label: "Low", dot: "bg-warn-fill" },
  high: { label: "High", dot: "bg-warn-fill" },
  normal: { label: "In range", dot: "bg-ok" },
  unknown: { label: "Range not read", dot: "bg-line-strong" },
};

function StatusPill({ status }: { status: LabResult["status"] }) {
  const s = STATUS[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink">
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}

/**
 * Where a value sits against the range printed on the report: a neutral track, the printed range as a
 * band, and one marker. Drawn only for a plain single range; anything else shows no bar.
 */
function RangeBar({ result, labels = true }: { result: LabResult; labels?: boolean }) {
  const bounds = rangeBounds(result.range);
  const value = Number(result.value);
  if (!bounds || !Number.isFinite(value)) return null;

  let min: number;
  let max: number;
  if (bounds.lo !== null && bounds.hi !== null) {
    const pad = (bounds.hi - bounds.lo) * 0.6;
    min = bounds.lo - pad;
    max = bounds.hi + pad;
  } else if (bounds.hi !== null) {
    min = 0;
    max = bounds.hi * 1.6;
  } else {
    min = 0;
    max = (bounds.lo as number) * 2;
  }
  if (!(max > min)) return null;
  const pct = (n: number) => Math.min(100, Math.max(0, ((n - min) / (max - min)) * 100));
  const bandStart = bounds.lo !== null ? pct(bounds.lo) : 0;
  const bandEnd = bounds.hi !== null ? pct(bounds.hi) : 100;
  const marker = Math.min(98, Math.max(2, pct(value)));
  const inRange = result.status === "normal";

  return (
    <div
      role="img"
      aria-label={`${result.test}: ${result.value} ${result.unit}, ${STATUS[result.status].label.toLowerCase()}, printed range ${result.range}`}
      title={`${result.value} ${result.unit} · range ${result.range}`}
    >
      <div className="relative h-2 rounded-full bg-raised">
        <div
          className="absolute inset-y-0 rounded-full bg-ok/25"
          style={{ left: `${bandStart}%`, width: `${Math.max(0, bandEnd - bandStart)}%` }}
        />
        <div
          className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface ${inRange ? "bg-ok" : "bg-warn-fill"}`}
          style={{ left: `${marker}%` }}
        />
      </div>
      {labels && (
        <div className="relative mt-1 h-4 text-[11px] tabular-nums text-ink-3">
          {bounds.lo !== null && (
            <span className="absolute -translate-x-1/2" style={{ left: `${bandStart}%` }}>
              {bounds.lo}
            </span>
          )}
          {bounds.hi !== null && (
            <span className="absolute -translate-x-1/2" style={{ left: `${bandEnd}%` }}>
              {bounds.hi}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/** One strip showing how the checked results split. Segments are separated by a gap, with a labelled legend. */
function Overview({ inRange, outside, unread }: { inRange: number; outside: number; unread: number }) {
  const total = inRange + outside + unread;
  const parts = [
    { key: "outside", count: outside, label: "Outside range", className: "bg-warn-fill" },
    { key: "in", count: inRange, label: "In range", className: "bg-ok" },
    { key: "unread", count: unread, label: "Range not read", className: "bg-line-strong" },
  ];
  return (
    <div className="space-y-3">
      <p className="text-[15px] text-ink">
        <span className="text-3xl font-medium tabular-nums">{outside}</span>
        <span className="text-ink-2"> of {total} results {outside === 1 ? "is" : "are"} outside the printed range</span>
      </p>
      <div className="flex h-2.5 gap-0.5" aria-hidden="true">
        {parts
          .filter((p) => p.count > 0)
          .map((p) => (
            <div key={p.key} className={`rounded-full ${p.className}`} style={{ flexGrow: p.count, flexBasis: 0 }} />
          ))}
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink-2">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${p.className}`} aria-hidden="true" />
            <span className="font-medium tabular-nums text-ink">{p.count}</span> {p.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultCard({ result }: { result: LabResult }) {
  return (
    <li className="space-y-2.5 rounded-lg border border-line p-3.5 sm:space-y-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words text-sm font-medium text-ink">{result.test}</span>
        <StatusPill status={result.status} />
      </div>
      <div className="text-2xl font-medium tabular-nums text-ink">
        {result.value}
        {result.unit && <span className="ml-1 text-sm font-normal text-ink-3">{result.unit}</span>}
      </div>
      <RangeBar result={result} />
      {!rangeBounds(result.range) && result.range && <p className="text-[13px] text-ink-3">Range {result.range}</p>}
      {result.reference && (
        <details className="border-t border-line pt-2.5 text-[13px]">
          <summary className="cursor-pointer text-ink-2 hover:text-ink">About this test</summary>
          <div className="mt-2 space-y-2" lang="en">
            <p className="leading-relaxed text-ink-2">{result.reference.summary}</p>
            <p className="text-ink-3">
              Source:{" "}
              <a
                href={result.reference.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink-2 underline underline-offset-2 hover:text-ink"
              >
                {result.reference.title}, MedlinePlus.gov
                <span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              (US National Library of Medicine, in English). General information, not about your result.
            </p>
          </div>
        </details>
      )}
    </li>
  );
}

function ResultRow({ result }: { result: LabResult }) {
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 sm:grid-cols-[minmax(0,1fr)_7rem_7rem_8rem]">
      <span className="min-w-0 break-words text-sm text-ink">{result.test}</span>
      <span className="text-right text-sm tabular-nums text-ink sm:text-left">
        {result.value}
        {result.unit && <span className="text-ink-3"> {result.unit}</span>}
      </span>
      <span className="hidden sm:block">
        <RangeBar result={result} labels={false} />
      </span>
      <span className="col-span-2 flex items-center justify-between gap-3 sm:col-span-1 sm:justify-end">
        {result.range && <span className="text-[13px] text-ink-3 sm:hidden">Range {result.range}</span>}
        <StatusPill status={result.status} />
      </span>
    </li>
  );
}

type SuggestionTab = { key: string; label: string; icon: React.ReactNode; items: Suggestion[] };

/** The suggestion groups behind tabs, so a long report stays short enough to read on a phone. */
function Suggestions({ insights, languageName }: { insights: ReportInsights; languageName: string }) {
  const tabs: SuggestionTab[] = [
    { key: "improve", label: "Health", icon: <Salad />, items: insights.improve },
    { key: "exercises", label: "Exercises", icon: <Activity />, items: insights.exercises },
    { key: "tips", label: "Tips", icon: <Lightbulb />, items: insights.tips },
    { key: "doctor", label: "Doctor", icon: <Stethoscope />, items: insights.askDoctor.map((text) => ({ text, basedOn: "" })) },
  ].filter((t) => t.items.length > 0);
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  if (!current) return null;
  const titles: Record<string, string> = {
    improve: "Improve your health",
    exercises: "Exercises for you",
    tips: "Health tips",
    doctor: "Questions to ask your doctor",
  };

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="label">Your suggestions</h3>
        <span className="text-[13px] text-ink-3">Written in {languageName}</span>
      </div>
      <div className="seg w-full" role="group" aria-label="Suggestion type">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.key === current.key}
            onClick={() => setActive(t.key)}
            className="flex-1"
          >
            {t.label}
            <span className="ml-1.5 tabular-nums text-ink-3">{t.items.length}</span>
          </button>
        ))}
      </div>
      <div className="rounded-lg border border-line" aria-live="polite">
        <h4 className="flex items-center gap-2.5 border-b border-line px-4 py-3 text-sm font-medium text-ink">
          <span className="grid h-7 w-7 place-items-center rounded-full bg-accent-soft text-accent-ink">{current.icon}</span>
          {titles[current.key]}
        </h4>
        <ul className="divide-y divide-line">
          {current.items.map((item, idx) => (
            <li key={idx} className="px-4 py-3">
              <p className="native text-sm text-ink">{item.text}</p>
              {item.basedOn && <p className="mt-1 text-[13px] text-ink-3">Based on {item.basedOn}</p>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Checked results and suggestions for a scanned lab report. */
export default function ReportDashboard({ state, insights, note, languageName, partial = false }: ReportDashboardProps) {
  if (state === "loading") {
    return (
      <div role="status" className="space-y-3" aria-label="Checking the results and preparing your suggestions">
        <p className="text-[13px] text-ink-2">
          Checking the results and preparing your suggestions. This takes about 15 seconds.
        </p>
        <div className="h-2.5 animate-pulse rounded-full bg-raised" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="h-28 animate-pulse rounded-lg bg-raised" />
          <div className="h-28 animate-pulse rounded-lg bg-raised" />
        </div>
      </div>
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
    <div className="space-y-7">
      {partial ? (
        <div className="space-y-2">
          <p className="text-[15px] text-ink">
            <span className="text-3xl font-medium tabular-nums">{flagged.length}</span>
            <span className="text-ink-2"> {flagged.length === 1 ? "result was" : "results were"} outside the printed range</span>
          </p>
          {note && <p className="text-[13px] text-ink-2">{note}</p>}
        </div>
      ) : (
        <Overview inRange={inRange} outside={flagged.length} unread={unread} />
      )}

      <div className="grid items-start gap-7 xl:grid-cols-12 xl:gap-8">
        {/* Results */}
        <div className="space-y-7 xl:col-span-7">
          <section className="space-y-3">
            <h3 className="label">Outside the printed range</h3>
            {flagged.length === 0 ? (
              <p className="text-[13px] text-ink-2">No result that could be checked is outside its printed range.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2">
                {flagged.map((r, idx) => (
                  <ResultCard key={idx} result={r} />
                ))}
              </ul>
            )}
          </section>

          <details hidden={partial}>
            <summary className="cursor-pointer text-sm font-medium text-ink">All {insights.results.length} checked results</summary>
            <ul className="mt-2 divide-y divide-line border-y border-line">
              {insights.results.map((r, idx) => (
                <ResultRow key={idx} result={r} />
              ))}
            </ul>
            {insights.droppedRows > 0 && (
              <p className="mt-2 text-[13px] text-ink-3">
                {insights.droppedRows} more {insights.droppedRows === 1 ? "row was" : "rows were"} left out because{" "}
                {insights.droppedRows === 1 ? "it has" : "they have"} no number or could not be matched to the report.
              </p>
            )}
          </details>
        </div>

        {/* Suggestions: beside the results on wide screens, and kept in view while they scroll */}
        <div className="space-y-4 xl:sticky xl:top-8 xl:col-span-5">
          {hasSuggestions ? (
            <Suggestions insights={insights} languageName={languageName} />
          ) : (
            note && !partial && <p className="well px-4 py-3 text-[13px] text-ink-2">{note}</p>
          )}
          <p className="well flex items-start gap-2 px-4 py-3 text-[13px] text-ink-2">
            <HeartPulse className="mt-0.5 shrink-0 text-ink-3" />
            <span>
              Low, High and In range come from the ranges printed on your report. Outside a range is not always a
              problem. This is general fitness and food guidance, not a diagnosis. Discuss your results with your doctor
              before changing treatment.
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}
