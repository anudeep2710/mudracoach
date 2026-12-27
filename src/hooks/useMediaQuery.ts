"use client";

import { useEffect, useState } from "react";

/** Screens without the desktop sidebar: phones and most tablets. Matches Tailwind's `lg` breakpoint. */
export const SMALL_SCREEN = "(max-width: 1023.98px)";

/** False until the page has loaded, then follows the screen, including when it is turned. */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const list = window.matchMedia(query);
    const update = () => setMatches(list.matches);
    update();
    list.addEventListener("change", update);
    return () => list.removeEventListener("change", update);
  }, [query]);
  return matches;
}
