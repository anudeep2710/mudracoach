// What the user did this week, worked out from their saved workouts. Plain arithmetic, no AI.
// Days are counted in the user's own time zone, so this runs in the browser.

export interface WeekStats {
  /** Days with at least one saved workout since Monday. */
  daysThisWeek: number;
  repsThisWeek: number;
  repsLastWeek: number;
  /** Days in a row with a workout, ending today or yesterday. 0 when the run is broken. */
  streakDays: number;
  /** True when there is no saved workout at all. */
  empty: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function dayStart(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Monday 00:00 of the week `now` falls in, local time. */
function weekStart(now: Date): number {
  const sinceMonday = (now.getDay() + 6) % 7;
  return dayStart(new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMonday));
}

export function weekStats(sessions: { reps: number; createdAt: string }[], now: Date = new Date()): WeekStats {
  const thisWeek = weekStart(now);
  const lastWeek = dayStart(new Date(thisWeek - 3 * DAY_MS)) - 0; // any moment in the previous week
  const lastWeekStart = weekStart(new Date(lastWeek));
  const days = new Set<number>();
  const daysInWeek = new Set<number>();
  let repsThisWeek = 0;
  let repsLastWeek = 0;

  for (const s of sessions) {
    const at = new Date(s.createdAt);
    if (Number.isNaN(at.getTime())) continue;
    const day = dayStart(at);
    const reps = Number.isFinite(s.reps) && s.reps > 0 ? s.reps : 0;
    days.add(day);
    if (day >= thisWeek) {
      daysInWeek.add(day);
      repsThisWeek += reps;
    } else if (day >= lastWeekStart) {
      repsLastWeek += reps;
    }
  }

  // A run still counts if today has no workout yet, as long as yesterday had one.
  const today = dayStart(now);
  let cursor = new Date(today);
  if (!days.has(today)) cursor = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  let streakDays = 0;
  while (days.has(dayStart(cursor))) {
    streakDays++;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() - 1);
  }

  return { daysThisWeek: daysInWeek.size, repsThisWeek, repsLastWeek, streakDays, empty: days.size === 0 };
}
