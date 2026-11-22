export interface ContributionMetric {
  total: number;
  you: number;
}
export interface MonthlyContribution {
  period: string;
  calories: ContributionMetric;
  steps: ContributionMetric;
  workoutDays: ContributionMetric;
  activeDays: ContributionMetric;
}

/** A share is meaningful only when both values describe the same population,
 * period and additive metric. Inconsistent or unavailable values are not zero.
 */
export function contributionPercent(total: unknown, you: unknown): number | null {
  if (typeof total !== "number" || typeof you !== "number" ||
      !Number.isFinite(total) || !Number.isFinite(you) ||
      total < 0 || you < 0 || you > total) return null;
  return total === 0 ? 0 : (you / total) * 100;
}

type ContributionActivity = {
  userId: string;
  date: string;
  calories: number;
  steps?: number | null;
  workoutType?: string | null;
};

/** Mirrors existing monthly team aggregation: source rows for a member/day
 * use their maximum calorie and step values, never the sum of duplicate syncs.
 * Workout days are NOT a count of discrete workout sessions.
 * Callers supply the same eligible members' activity rows used for team totals.
 */
export function aggregateMonthlyContribution(
  activities: ContributionActivity[], userId: string, year: number, month: number,
): MonthlyContribution {
  if (!Number.isInteger(year) || year < 1 || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Invalid contribution period");
  }
  const period = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}`;
  const byDay = new Map<string, { userId: string; calories: number; steps: number; workout: boolean }>();
  for (const activity of activities) {
    if (!activity.date.startsWith(`${period}-`)) continue;
    if (!Number.isFinite(activity.calories) || !Number.isFinite(activity.steps ?? 0)) {
      throw new Error("Invalid contribution activity");
    }
    const key = `${activity.userId}:${activity.date}`;
    const previous = byDay.get(key);
    byDay.set(key, {
      userId: activity.userId,
      calories: Math.max(previous?.calories ?? 0, activity.calories),
      steps: Math.max(previous?.steps ?? 0, activity.steps ?? 0),
      workout: Boolean(previous?.workout || activity.workoutType?.trim()),
    });
  }
  const result: MonthlyContribution = {
    period,
    calories: { total: 0, you: 0 }, steps: { total: 0, you: 0 },
    workoutDays: { total: 0, you: 0 }, activeDays: { total: 0, you: 0 },
  };
  for (const day of Array.from(byDay.values())) {
    const values = {
      calories: day.calories, steps: day.steps, workoutDays: Number(day.workout),
      activeDays: Number(day.calories > 0 || day.steps > 0 || day.workout),
    };
    for (const key of ["calories", "steps", "workoutDays", "activeDays"] as const) {
      result[key].total += values[key];
      if (day.userId === userId) result[key].you += values[key];
    }
  }
  return result;
}
