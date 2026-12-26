// How a movement's form score has moved over its most recent saved sets. Plain arithmetic, no AI.

export interface FormTrend {
  exercise: string;
  /** How many scored sets the trend covers (2 to 4). */
  sets: number;
  /** Form score of the oldest of those sets, 0-100, rounded. */
  from: number;
  /** Form score of the newest, 0-100, rounded. */
  to: number;
}

const MAX_SETS = 4;

/**
 * One trend per movement that has at least two sets with a form score, newest-trained movement first.
 * `sessions` may be in any order; sets without a score or with an unreadable date are skipped.
 */
export function formTrends(sessions: { exercise: string; formScore: number | null; createdAt: string }[]): FormTrend[] {
  const byExercise = new Map<string, { at: number; score: number }[]>();
  for (const s of sessions) {
    const at = new Date(s.createdAt).getTime();
    if (!s.exercise || s.formScore === null || !Number.isFinite(s.formScore) || Number.isNaN(at)) continue;
    const list = byExercise.get(s.exercise) ?? [];
    list.push({ at, score: s.formScore });
    byExercise.set(s.exercise, list);
  }

  const out: (FormTrend & { latest: number })[] = [];
  for (const [exercise, list] of byExercise) {
    if (list.length < 2) continue;
    const recent = list.sort((a, b) => a.at - b.at).slice(-MAX_SETS);
    out.push({
      exercise,
      sets: recent.length,
      from: Math.round(recent[0].score),
      to: Math.round(recent[recent.length - 1].score),
      latest: recent[recent.length - 1].at,
    });
  }
  return out.sort((a, b) => b.latest - a.latest).map(({ exercise, sets, from, to }) => ({ exercise, sets, from, to }));
}

/** "Squat form: 76% to 89% over the last 4 sets", or "steady at 85%" when it has not moved. */
export function formTrendLine(t: FormTrend): string {
  const span = `over the last ${t.sets} sets`;
  return t.from === t.to ? `${t.exercise} form: steady at ${t.to}% ${span}` : `${t.exercise} form: ${t.from}% to ${t.to}% ${span}`;
}
