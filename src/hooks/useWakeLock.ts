"use client";

import { useEffect } from "react";

/** Keeps the screen on while `active`. Nobody touches the phone during a set, so it would otherwise go dark. */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const request = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (done) void next.release();
        else lock = next;
      } catch {
        // Refused, for example in battery saver. The set still works.
      }
    };
    void request();
    // The browser drops the lock when the app is hidden, so ask again on return.
    document.addEventListener("visibilitychange", request);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", request);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
