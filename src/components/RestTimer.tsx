"use client";

import React, { useEffect, useRef, useState } from "react";
import { Timer } from "lucide-react";

/** Counts down the rest after a set. `endsAt` is a clock time, so a slowed or hidden tab stays correct. */
export default function RestTimer({ endsAt, onEnd, onSkip }: { endsAt: number; onEnd: () => void; onSkip: () => void }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
  const onEndRef = useRef(onEnd);
  onEndRef.current = onEnd;

  useEffect(() => {
    const tick = () => {
      const seconds = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      setLeft(seconds);
      if (seconds > 0) return;
      window.clearInterval(timer);
      onEndRef.current();
    };
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [endsAt]);

  return (
    <div className="card flex items-center justify-between gap-3 px-4 py-3">
      <p className="flex items-center gap-2 text-sm text-ink">
        <Timer className="text-ink-3" />
        Rest
        <span role="timer" className="figure text-lg">
          {left}s
        </span>
      </p>
      <button type="button" onClick={onSkip} className="btn btn-ghost btn-sm">
        Skip rest
      </button>
    </div>
  );
}
