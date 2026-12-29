"use client";

import React, { useState } from "react";
import { Activity, AlertCircle, HeartPulse, Lightbulb, Salad, Stethoscope } from "lucide-react";
import { formatDay } from "@/lib/format";
import UiText from "@/components/UiText";
import Sparkline from "@/components/Sparkline";
import ExerciseHowTo from "@/components/ExerciseHowTo";
import { flaggedJointLoadedBy } from "@/lib/wger";
import { direction, numericValue, type Reading } from "@/lib/trends";
import {
  isMisread,
  outOfRange,
  rangeBounds,
  unreadSentence,
  type LabResult,
  type ReportInsights,
  type Suggestion,
} from "@/lib/labInsights";

interface ReportDashboardProps {
  state: "loading" | "ready" | "unavailable";
  insights: ReportInsights | null;
  note: string | null;
  languageName: string;
  /** The language of the safety lines, such as "te-IN". */
  languageCode: string;
  /** True for an older saved scan that kept only its out-of-range results: totals are not shown. */
  partial?: boolean;
  /** Readings of the same test from reports scanned earlier, oldest first. Empty when there are none. */
  earlierFor?: (result: LabResult) => Reading[];
  /** The profile's injury flags. The steps of an exercise that loads a flagged joint are held back. */
  injuryFlags?: readonly string[];
}

// Status is carried by a dot plus a word, never by colour alone. Text stays in the text inks.
const STATUS: Record<LabResult["status"], { label: string; dot: string }> = {
  low: { label: "Low", dot: "bg-warn-fill" },
  high: { label: "High", dot: "bg-warn-fill" },
  normal: { label: "In range", dot: "bg-ok" },
  unknown: { label: "Range not read", dot: "bg-line-strong" },
};

function StatusPill({ status, source }: { status: LabResult["status"]; source?: LabResult["statusSource"] }) {
  const s = STATUS[status];
  const label =
    source === "lab" && (status === "high" || status === "low")
      ? `${s.label} · lab flag`
      : s.label;
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium text-ink">
      <span className={`h-2 w-2 rounded-full ${s.dot}`} aria-hidden="true" />
      {label}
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
function Overview({
  inRange,
  outside,
  noRange,
  misread,
  unread,
}: {
  inRange: number;
  outside: number;
  noRange: number;
  misread: number;
  unread: number;
}) {
  const total = inRange + outside + noRange + misread + unread;
  // Anything that could not be read or checked needs a look too: it must never pass for "in range".
  const look = total - inRange;
  const parts = [
    { key: "outside", count: outside, label: "Outside range", className: "bg-warn-fill" },
    { key: "in", count: inRange, label: "In range", className: "bg-ok" },
    { key: "misread", count: misread, label: "Looks misread", className: "bg-bad" },
    { key: "unread", count: unread, label: "Could not be read", className: "bg-ink-3" },
    { key: "norange", count: noRange, label: "Range not read", className: "bg-line-strong" },
  ].filter((p) => p.count > 0 || p.key === "outside" || p.key === "in");
  return (
    <div className="space-y-3">
      <p className="text-[15px] text-ink">
        {look > 0 ? (
          <>
            <span className="text-3xl font-medium tabular-nums">{look}</span>
            <span className="text-ink-2"> of {total} results {look === 1 ? "needs" : "need"} a look</span>
          </>
        ) : (
          <>
            <span className="text-3xl font-medium tabular-nums">{total}</span>
            <span className="text-ink-2"> {total === 1 ? "result" : "results"} read. Check them against the paper and ask your doctor.</span>
          </>
        )}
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

/**
 * This result against the same test in earlier reports: a small line of values, oldest to newest, and
 * one plain sentence. Text carries the meaning; the line only shows the shape.
 */
function Trend({ result, earlier }: { result: LabResult; earlier: Reading[] }) {
  const current = numericValue(result.value);
  if (current === null || earlier.length === 0) return null;
  const past = earlier.slice(-5);
  const values = [...past.map((r) => r.value), current];
  const last = past[past.length - 1];
  const dir = direction(last.value, current);
  const word = dir === "same" ? "Same as" : dir === "up" ? "Up from" : "Down from";
  const label = `${result.test}: ${past.map((r) => `${r.valueText} scanned ${formatDay(r.at)}`).join(", ")}, now ${result.value}`;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-2.5">
      <Sparkline values={values} label={label} />
      {/* Beside the line when there is room for a readable sentence, otherwise under it. */}
      <p className="min-w-[9.5rem] flex-1 text-[13px] text-ink-2">
        <span className="font-medium text-ink">
          {word} {last.valueText}
        </span>{" "}
        in the report scanned {formatDay(last.at)}
        {past.length > 1 && ` · ${past.length + 1} readings`}
      </p>
    </div>
  );
}

function ResultCard({ result, earlier = [], code }: { result: LabResult; earlier?: Reading[]; code: string }) {
  const misread = isMisread(result);
  const isLabOnly = !misread && result.statusSource === "lab" && !rangeBounds(result.range);
  return (
    <li className="flex flex-col gap-2.5 rounded-lg border border-line p-3.5 sm:gap-3 sm:p-4">
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0 break-words text-sm font-medium text-ink">{result.test}</span>
        {!misread && <StatusPill status={result.status} source={result.statusSource} />}
      </div>
      {misread && (
        <p className="flex items-start gap-1.5 text-[13px] font-medium text-bad">
          <AlertCircle className="mt-0.5 shrink-0" />
          <UiText k="report_misread" code={code} />
        </p>
      )}
      <div className="text-2xl font-medium tabular-nums text-ink">
        {result.value}
        {result.unit && <span className="ml-1 text-sm font-normal text-ink-3">{result.unit}</span>}
      </div>
      {!misread && <RangeBar result={result} />}
      {(misread || !rangeBounds(result.range)) && result.range && <p className="text-[13px] text-ink-3">Printed range {result.range}</p>}
      {isLabOnly && !result.range && (
        <p className="text-[13px] text-ink-3">
          Marked {result.status} on your report. No numeric range could be read to check it against.
        </p>
      )}
      {!misread && <Trend result={result} earlier={earlier} />}
      {result.reference && (
        <details className="mt-auto border-t border-line pt-2.5 text-[13px]">
          <summary className="cursor-pointer text-ink-2 hover:text-ink">What this test measures</summary>
          <div className="mt-2 space-y-2" lang="en">
            <p className="leading-relaxed text-ink-2">{result.reference.summary}</p>
            <p className="text-ink-3">
              From{" "}
              <a
                href={result.reference.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink-2 underline underline-offset-2 hover:text-ink"
              >
                {result.reference.title}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>{" "}
              (MedlinePlus, US National Library of Medicine, in English). About the test in general, not your result.
            </p>
          </div>
        </details>
      )}
    </li>
  );
}

function ResultRow({ result }: { result: LabResult }) {
  return (
    <li className="grid break-inside-avoid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2.5 @xl:grid-cols-[minmax(0,1fr)_7rem_7rem_8rem]">
      <span className="min-w-0 break-words text-sm text-ink">{result.test}</span>
      <span className="text-right text-sm tabular-nums text-ink sm:text-left">
        {result.value}
        {result.unit && <span className="text-ink-3"> {result.unit}</span>}
      </span>
      <span className="hidden sm:block">
        <RangeBar result={result} labels={false} />
      </span>
      <span className="col-span-2 flex items-center justify-between gap-3 @xl:col-span-1 @xl:justify-end">
        {result.range && <span className="text-[13px] text-ink-3 sm:hidden">Range {result.range}</span>}
        <StatusPill status={result.status} source={result.statusSource} />
      </span>
    </li>
  );
}

type SuggestionTab = { key: string; label: string; icon: React.ReactNode; items: Suggestion[] };

/** The suggestion groups behind tabs, so a long report stays short enough to read on a phone. */
/** The exercise's steps, or one line saying why they are held back when it loads a joint the user flagged. */
function ExerciseSteps({ name, injuryFlags }: { name: string; injuryFlags?: readonly string[] }) {
  const joint = flaggedJointLoadedBy(name, injuryFlags);
  if (!joint) return <ExerciseHowTo key={name} name={name} />;
  return (
    <p className="mt-2 text-[13px] text-ink-2" lang="en">
      Steps for {name} are not shown: it loads your flagged {joint}. Ask your physio or doctor before you try it.
    </p>
  );
}

function Suggestions({
  insights,
  languageName,
  injuryFlags,
}: {
  insights: ReportInsights;
  languageName: string;
  injuryFlags?: readonly string[];
}) {
  const tabs: SuggestionTab[] = [
    { key: "improve", label: "Food and habits", icon: <Salad />, items: insights.improve },
    { key: "exercises", label: "Exercise", icon: <Activity />, items: insights.exercises },
    { key: "tips", label: "Tips", icon: <Lightbulb />, items: insights.tips },
  ].filter((t) => t.items.length > 0);
  const [active, setActive] = useState(tabs[0]?.key ?? "");
  const current = tabs.find((t) => t.key === active) ?? tabs[0];
  if (!current) return null;
  const titles: Record<string, string> = {
    improve: "Food and habits",
    exercises: "Exercise topics to discuss",
    tips: "Health tips",
  };

  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="label">Your suggestions</h3>
        <span className="text-[13px] text-ink-3">Suggestions in {languageName}</span>
      </div>
      {/* Each tab is as wide as its label and never breaks inside it; when the column is too narrow for
          one row, whole tabs move to a second row. */}
      <div className="seg flex w-full flex-wrap" role="group" aria-label="Suggestion type">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.key === current.key}
            onClick={() => setActive(t.key)}
            className="flex-auto whitespace-nowrap"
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
              <p className="native max-w-[85ch] text-sm text-ink">{item.text}</p>
              {item.basedOn && <p className="mt-1 text-[13px] text-ink-3">Based on {item.basedOn}</p>}
              {current.key === "exercises" && item.exercise && <ExerciseSteps name={item.exercise} injuryFlags={injuryFlags} />}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/** Checked results and suggestions for a scanned lab report. */
export default function ReportDashboard({
  state,
  insights,
  note,
  languageName,
  languageCode,
  partial = false,
  earlierFor,
  injuryFlags,
}: ReportDashboardProps) {
  if (state === "loading") {
    return (
      <div role="status" className="space-y-3" aria-label="Checking the results and preparing your suggestions">
        <p className="text-[13px] text-ink-2">
          Checking results against the ranges on your report and preparing suggestions.
        </p>
        <div className="h-2.5 rounded-full bg-raised" />
        {/* Same shape as the finished page, so nothing jumps when the results land. */}
        <div className="grid items-start gap-7 xl:grid-cols-12 xl:gap-8">
          <div className="grid gap-3 sm:grid-cols-2 xl:col-span-5 xl:grid-cols-1 2xl:col-span-4">
            <div className="h-24 rounded-lg border border-line bg-raised/60" />
            <div className="h-24 rounded-lg border border-line bg-raised/60" />
          </div>
          <div className="h-52 rounded-lg border border-line bg-raised/60 xl:col-span-7 2xl:col-span-8" />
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
  const misread = insights.results.filter(isMisread);
  const inRange = insights.results.filter((r) => r.status === "normal" && !isMisread(r));
  const noRange = insights.results.filter((r) => r.status === "unknown" && !isMisread(r));
  const unread = insights.droppedRows;
  const unreadText = unreadSentence(insights) ? (
    <>
      <UiText k={unread === 1 ? "report_unread_one" : "report_unread"} code={languageCode} n={unread} />
      {insights.unreadTests?.length ? ` Not read: ${insights.unreadTests.join(", ")}.` : ""}
    </>
  ) : null;
  // Three or more misread rows mean the photo was read badly: advice built on it is not shown at all.
  const adviceHidden = misread.length >= 3;
  const hasSuggestions = !adviceHidden && insights.improve.length + insights.exercises.length + insights.tips.length > 0;
  // Something to show beside the results: the suggestions, or the note that says why there are none.
  const beside = hasSuggestions || Boolean(note && !partial);

  return (
    <div className="space-y-7">
      <p className="well px-4 py-2.5 text-[13px] text-ink-2">
        <UiText k="report_ai_read" code={languageCode} />
      </p>
      {(misread.length > 0 || unreadText) && (
        <div role="alert" className="well space-y-2 px-4 py-3 text-sm font-medium text-ink">
          {[
            misread.length > 0 && <UiText k="report_some_misread" code={languageCode} />,
            adviceHidden && <UiText k="report_hidden" code={languageCode} />,
            unreadText,
          ]
            .filter(Boolean)
            .map((line, i) => (
            <p key={i} className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 shrink-0 text-bad" />
              <span className="min-w-0 break-words">{line}</span>
            </p>
          ))}
        </div>
      )}
      {partial ? (
        <div className="space-y-2">
          <p className="text-[15px] text-ink">
            <span className="text-3xl font-medium tabular-nums">{flagged.length}</span>
            <span className="text-ink-2"> {flagged.length === 1 ? "result was" : "results were"} outside the printed range</span>
          </p>
          {note && <p className="text-[13px] text-ink-2">{note}</p>}
        </div>
      ) : (
        <Overview
          inRange={inRange.length}
          outside={flagged.length}
          noRange={noRange.length}
          misread={misread.length}
          unread={insights.droppedRows}
        />
      )}

      {insights.askDoctor.length > 0 && (
        <section className="space-y-3">
          <h3 className="label flex items-center gap-2">
            <Stethoscope className="text-ink-3" />
            Questions to ask your doctor
          </h3>
          <ul className="divide-y divide-line rounded-lg border border-line">
            {insights.askDoctor.map((question, idx) => (
              <li key={idx} className="native px-4 py-3 text-sm text-ink">
                {question}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Wide screens: the flagged results sit in a narrower column beside the suggestions, which hold the long
          reading text. Both columns stick to the top, so whichever is shorter stays in view while the other
          scrolls and no half of the page is left empty. */}
      <div className="grid items-start gap-7 xl:grid-cols-12 xl:gap-8">
        <section className={`space-y-3 xl:sticky xl:top-8 ${beside ? "xl:col-span-5 2xl:col-span-4" : "xl:col-span-12"}`}>
          <h3 className="label">Results to look at first</h3>
          {flagged.length + misread.length === 0 ? (
            <p className="text-[13px] text-ink-2">
              {unreadText || "No Low or High was found. Check the paper and ask your doctor."}
            </p>
          ) : (
            // As many cards across as fit at 17rem each; one under another in the narrow column beside the suggestions.
            <ul className={`grid grid-cols-[repeat(auto-fit,minmax(min(17rem,100%),1fr))] gap-3 ${beside ? "xl:grid-cols-1" : ""}`}>
              {[...misread, ...flagged].map((r, idx) => (
                <ResultCard key={idx} result={r} earlier={earlierFor?.(r)} code={languageCode} />
              ))}
            </ul>
          )}
          {noRange.length > 0 && (
            <>
              <h3 className="label pt-2">No range to check against</h3>
              <ul className="@container divide-y divide-line border-y border-line">
                {noRange.map((r, idx) => (
                  <ResultRow key={idx} result={r} />
                ))}
              </ul>
            </>
          )}
        </section>

        {beside && (
          <div className="space-y-4 xl:sticky xl:top-8 xl:col-span-7 2xl:col-span-8">
            {hasSuggestions ? (
              <Suggestions insights={insights} languageName={languageName} injuryFlags={injuryFlags} />
            ) : (
              <p className="well px-4 py-3 text-[13px] text-ink-2">{note}</p>
            )}
          </div>
        )}
      </div>

      {/* In-range results come last, across the full width; two columns of rows once there is room for them. */}
      <details hidden={partial || inRange.length === 0} className="@container">
        <summary className="cursor-pointer text-sm font-medium text-ink">
          {inRange.length} read as in the printed range{misread.length > 0 ? ". Check these against the paper too." : ""}
        </summary>
        <ul className="mt-2 divide-y divide-line border-y border-line @6xl:columns-2 @6xl:gap-10">
          {inRange.map((r, idx) => (
            <ResultRow key={idx} result={r} />
          ))}
        </ul>
      </details>

      <p className="well flex items-start gap-2 px-4 py-3 text-[13px] text-ink-2">
        <HeartPulse className="mt-0.5 shrink-0 text-ink-3" />
        <span>
          High and Low come from the range printed on your report, or from the lab&apos;s own H or L mark where no
          numeric range could be read. This is general fitness and food guidance, not a diagnosis. Discuss your
          results with your doctor before changing treatment.
        </span>
      </p>
      {/* Only what this screen really calls: Document AI reads the file, 105B copies the rows and writes the advice. */}
      <p className="text-[13px] text-ink-3">
        Read by Sarvam Document AI.{" "}
        {hasSuggestions || insights.askDoctor.length > 0
          ? `Explained in ${languageName} by Sarvam 105B.`
          : "Results picked out by Sarvam 105B."}
      </p>
    </div>
  );
}
