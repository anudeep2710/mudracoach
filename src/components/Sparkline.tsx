import React from "react";

/**
 * A small line of readings, oldest to newest, with the newest one filled in. It only shows the shape:
 * the values themselves are always written out next to it, and `label` reads them to a screen reader.
 */
export default function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const W = 120;
  const H = 30;
  const x = (i: number) => 6 + (i * (W - 12)) / (values.length - 1);
  const y = (v: number) => (hi === lo ? H / 2 : H - 6 - ((v - lo) / (hi - lo)) * (H - 12));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[30px] w-[120px] shrink-0 text-ink-3" role="img" aria-label={label}>
      <polyline
        points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {values.map((v, i) =>
        i === values.length - 1 ? (
          <circle key={i} cx={x(i)} cy={y(v)} r="4.5" className="fill-ink stroke-surface" strokeWidth="2" />
        ) : (
          <circle key={i} cx={x(i)} cy={y(v)} r="3" className="fill-surface" stroke="currentColor" strokeWidth="2" />
        )
      )}
    </svg>
  );
}
