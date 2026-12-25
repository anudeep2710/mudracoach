import React from "react";

/** The MudraCoach mark: a flat terracotta tile with the initial, plus the wordmark in the interface face. */
export function Mark({ size = 24 }: { size?: 24 | 32 }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-md bg-accent font-semibold text-white ${
        size === 32 ? "size-8 text-base" : "size-6 text-[13px]"
      }`}
    >
      M
    </span>
  );
}

export function Wordmark() {
  return (
    <span className="flex items-center gap-2">
      <Mark />
      <span className="text-base font-semibold leading-none text-ink">MudraCoach</span>
    </span>
  );
}
