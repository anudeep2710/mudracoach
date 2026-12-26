import React from "react";
import Link from "next/link";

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

/**
 * The logo is the home link on every screen. "/" is the landing page when signed out and the
 * Spotter dashboard when signed in; `onClick` lets a screen that already lives at "/" reset itself.
 */
export function Wordmark({ onClick }: { onClick?: () => void }) {
  return (
    <Link href="/" onClick={onClick} aria-label="MudraCoach home" className="flex items-center gap-2 rounded-md">
      <Mark />
      <span className="text-base font-semibold leading-none text-ink">MudraCoach</span>
    </Link>
  );
}
