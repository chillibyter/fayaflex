export const STREAK_TIMEZONE = "Africa/Johannesburg";
const DAY_MS = 86_400_000;
const calendar = new Intl.DateTimeFormat("en-CA", {
  timeZone: STREAK_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit",
});
type StreakActivity = {
  date: string;
  workoutType?: string | null;
  calories?: number | null;
  steps?: number | null;
  durationMinutes?: number | null;
  distanceMeters?: number | null;
};

/** A blank health-sync day is not activity. A recorded workout or any positive
 * activity measurement qualifies; no calorie/step target is required.
 */
export function qualifiesForStreak(activity: StreakActivity): boolean {
  return Boolean(activity.workoutType?.trim()) ||
    [activity.calories, activity.steps, activity.durationMinutes, activity.distanceMeters]
      .some(value => typeof value === "number" && Number.isFinite(value) && value > 0);
}

function dayNumber(date: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const time = Date.parse(`${date}T00:00:00.000Z`);
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) return null;
  return time / DAY_MS;
}

export function getActivityStreaks(activities: readonly StreakActivity[], now = new Date()) {
  const parts = calendar.formatToParts(now);
  const part = (name: string) => parts.find(item => item.type === name)!.value;
  const today = dayNumber(`${part("year")}-${part("month")}-${part("day")}`)!;
  const days = new Set<number>();
  for (const activity of activities) {
    const day = dayNumber(activity.date);
    if (day !== null && day <= today && qualifiesForStreak(activity)) days.add(day);
  }
  let current = 0;
  // Today remains open: yesterday's streak survives until today is missed.
  let cursor = days.has(today) ? today : today - 1;
  while (days.has(cursor)) { current++; cursor--; }
  let longest = 0;
  let run = 0;
  let previous: number | undefined;
  for (const day of Array.from(days).sort((a, b) => a - b)) {
    run = previous !== undefined && day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  }
  return { current, longest };
}

/** Qualifying SAST days (YYYY-MM-DD, ascending) within the last `windowDays`,
 * using exactly the same rule as the streak count. */
export function getActiveDates(activities: readonly StreakActivity[], now = new Date(), windowDays = 400): string[] {
  const parts = calendar.formatToParts(now);
  const part = (name: string) => parts.find(item => item.type === name)!.value;
  const today = dayNumber(`${part("year")}-${part("month")}-${part("day")}`)!;
  const days = new Set<number>();
  for (const activity of activities) {
    const day = dayNumber(activity.date);
    if (day !== null && day <= today && day > today - windowDays && qualifiesForStreak(activity)) days.add(day);
  }
  return Array.from(days).sort((a, b) => a - b).map(day => new Date(day * DAY_MS).toISOString().slice(0, 10));
}
