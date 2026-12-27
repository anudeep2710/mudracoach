"use client";

import { useEffect, useState } from "react";

/** Screens without the desktop sidebar: phones and most tablets. Matches Tailwind's `lg` breakpoint. */
export const SMALL_SCREEN = "(max-width: 1023.98px)";

/** Follows the screen, including when it is turned. For parts drawn only in the browser, after sign-in. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}
