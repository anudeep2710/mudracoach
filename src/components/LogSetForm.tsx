"use client";

import React, { useState } from "react";
import { EXERCISES } from "@/lib/pose/rules";
import { sentenceCase } from "@/lib/format";
import { EXERCISE_NAMES } from "@/lib/wger";

// Spotter's own movements first. Desk posture is held, not counted, and "Push-up" is Spotter's Pushup.
const CHOICES = [
  ...EXERCISES.filter((name) => name !== "Desk Posture"),
  ...EXERCISE_NAMES.filter((name) => name !== "Push-up"),
];

/** Logs sets done away from the camera. */
export default function LogSetForm({
  onLog,
}: {
  onLog: (input: { exercise: string; reps: number; sets: number }) => Promise<boolean>;
}) {
  const [exercise, setExercise] = useState<string>(CHOICES[0]);
  const [reps, setReps] = useState("");
  const [sets, setSets] = useState("1");
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      if (await onLog({ exercise, reps: Number(reps), sets: Number(sets) })) {
        setReps("");
        setSets("1");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card space-y-3 p-5" aria-labelledby="log-set-title">
      <div>
        <h2 id="log-set-title" className="section-title">
          Log a set
        </h2>
        <p className="text-[13px] text-ink-2">For sets done away from the camera. No AI call.</p>
      </div>
      <form onSubmit={submit} className="grid grid-cols-2 items-end gap-3 sm:grid-cols-[1fr_6rem_6rem_auto]">
        <label className="col-span-2 min-w-0 sm:col-span-1">
          <span className="text-[13px] text-ink-2">Exercise</span>
          <select value={exercise} onChange={(e) => setExercise(e.target.value)} className="field mt-1">
            {CHOICES.map((name) => (
              <option key={name} value={name}>
                {sentenceCase(name)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0">
          <span className="text-[13px] text-ink-2">Reps</span>
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={500}
            step={1}
            value={reps}
            onChange={(e) => setReps(e.target.value)}
            placeholder="12"
            className="field figure mt-1 font-normal"
          />
        </label>
        <label className="min-w-0">
          <span className="text-[13px] text-ink-2">Sets</span>
          <input
            type="number"
            inputMode="numeric"
            required
            min={1}
            max={10}
            step={1}
            value={sets}
            onChange={(e) => setSets(e.target.value)}
            className="field figure mt-1 font-normal"
          />
        </label>
        <button type="submit" disabled={saving} className="btn btn-secondary btn-lg col-span-2 sm:col-span-1">
          {saving ? "Logging" : "Log set"}
        </button>
      </form>
    </section>
  );
}
