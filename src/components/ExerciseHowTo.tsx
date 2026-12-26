"use client";

import React, { useRef, useState } from "react";
import * as api from "@/lib/api";
import type { ExerciseGuide, ExerciseMuscle } from "@/lib/wger";

type Load = { kind: "idle" } | { kind: "loading" } | { kind: "none"; message: string } | { kind: "ready"; guide: ExerciseGuide };

const BODY = {
  front: "https://wger.de/static/images/muscles/muscular_system_front.svg",
  back: "https://wger.de/static/images/muscles/muscular_system_back.svg",
};

/** One side of the body with the worked muscles drawn over it. The names are always written out next to it. */
function Body({ side, main, also }: { side: "front" | "back"; main: ExerciseMuscle[]; also: ExerciseMuscle[] }) {
  const onSide = (m: ExerciseMuscle) => m.front === (side === "front");
  const layers = [...main.filter(onSide), ...also.filter(onSide)];
  if (layers.length === 0) return null;
  const label = `${side === "front" ? "Front" : "Back"} of the body: ${layers.map((m) => m.name).join(", ")}`;
  return (
    <div
      role="img"
      aria-label={label}
      className="h-44 w-20 shrink-0 bg-contain bg-center bg-no-repeat"
      style={{ backgroundImage: [...layers.map((m) => `url("${m.image}")`), `url("${BODY[side]}")`].join(", ") }}
    />
  );
}

/**
 * "How to do it" for an exercise suggestion: steps and worked muscles from wger. It is asked for only when
 * the user opens it, and only for an exercise on the pinned list.
 */
export default function ExerciseHowTo({ name }: { name: string }) {
  const [load, setLoad] = useState<Load>({ kind: "idle" });
  const asked = useRef(false);

  const open = async (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (!event.currentTarget.open || asked.current) return;
    asked.current = true;
    setLoad({ kind: "loading" });
    const res = await api.getExerciseGuide(name);
    if (!res.ok) {
      asked.current = false; // lets the user close and open it again to retry
      return setLoad({ kind: "none", message: res.error });
    }
    if (!res.data.exercise) {
      asked.current = false;
      return setLoad({ kind: "none", message: "The steps could not be loaded right now. Close this and open it again in a few minutes." });
    }
    setLoad({ kind: "ready", guide: res.data.exercise });
  };

  const guide = load.kind === "ready" ? load.guide : null;
  const names = (list: ExerciseMuscle[]) => list.map((m) => m.name).join(", ");

  return (
    <details className="@container mt-2" onToggle={open}>
      <summary className="cursor-pointer text-[13px] font-medium text-ink">How to do it: {name}</summary>
      <div className="mt-2 space-y-3" lang="en" aria-live="polite">
        {load.kind === "loading" && <p className="text-[13px] text-ink-2">Loading the steps…</p>}
        {load.kind === "none" && <p className="text-[13px] text-ink-2">{load.message}</p>}
        {guide && (
          <>
            {/* Steps beside the muscle pictures when this fold-out is wide enough, otherwise above them. */}
            <div className="grid gap-4 @2xl:grid-cols-[minmax(0,1fr)_17rem] @2xl:gap-8">
              <div className="space-y-3">
                {guide.intro && <p className="text-[13px] text-ink-2">{guide.intro}</p>}
                <ol className="list-decimal space-y-1 pl-5 text-[13px] text-ink">
                  {guide.steps.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ol>
              </div>
              {guide.main.length + guide.also.length > 0 && (
                <div className="flex flex-wrap items-center gap-4 @2xl:content-start @2xl:items-start">
                  <Body side="front" main={guide.main} also={guide.also} />
                  <Body side="back" main={guide.main} also={guide.also} />
                  <dl className="min-w-0 flex-1 basis-40 space-y-1 text-[13px] @2xl:basis-full">
                    {guide.main.length > 0 && (
                      <div>
                        <dt className="text-ink-2">Main muscles</dt>
                        <dd className="text-ink">{names(guide.main)}</dd>
                      </div>
                    )}
                    {guide.also.length > 0 && (
                      <div>
                        <dt className="text-ink-2">Also worked</dt>
                        <dd className="text-ink">{names(guide.also)}</dd>
                      </div>
                    )}
                  </dl>
                </div>
              )}
            </div>
            <p className="max-w-[85ch] text-[13px] text-ink-2">
              Steps and pictures from{" "}
              <a className="underline" href={guide.url} target="_blank" rel="noopener noreferrer">
                wger: {guide.title}
              </a>
              {guide.author ? `, by ${guide.author}` : ""}, under{" "}
              {guide.licenceUrl ? (
                <a className="underline" href={guide.licenceUrl} target="_blank" rel="noopener noreferrer">
                  {guide.licence}
                </a>
              ) : (
                guide.licence
              )}
              . The text is wger&apos;s, cut into steps here. Written by volunteers, in English only.
              Stop if anything hurts, and follow your physio or doctor over these steps.
            </p>
          </>
        )}
      </div>
    </details>
  );
}
