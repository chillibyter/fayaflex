/**
 * Monthly global team score: the average daily calories of the team's
 * active members only. An active member logged more than 0 calories in the
 * period. Teams with no active members have no score and are not ranked.
 */
export interface TeamScoreActivity {
  userId: string;
  date: string | Date;
  calories: number | null;
}

export interface TeamScore {
  totalCalories: number;
  activeMemberCount: number;
  /** Average calories per active member per day, rounded. */
  score: number;
}

/** Max per user per day, so duplicate sources for one day never double count. */
export function caloriesByUser(activities: TeamScoreActivity[], memberIds?: Set<string>) {
  const byUserDate = new Map<string, number>();
  for (const act of activities) {
    if (memberIds && !memberIds.has(act.userId)) continue;
    const calories = Number(act.calories) || 0;
    if (calories <= 0) continue;
    const day = act.date instanceof Date ? act.date.toISOString().slice(0, 10) : String(act.date).slice(0, 10);
    const key = `${act.userId}\u0000${day}`;
    byUserDate.set(key, Math.max(byUserDate.get(key) || 0, calories));
  }
  const byUser = new Map<string, number>();
  byUserDate.forEach((calories, key) => {
    const userId = key.split("\u0000")[0];
    byUser.set(userId, (byUser.get(userId) || 0) + calories);
  });
  return byUser;
}

export function computeTeamScore(
  activities: TeamScoreActivity[],
  days: number,
  memberIds?: Set<string>,
): TeamScore {
  const byUser = caloriesByUser(activities, memberIds);
  let totalCalories = 0;
  byUser.forEach(c => { totalCalories += c; });
  const activeMemberCount = byUser.size;
  const score = activeMemberCount > 0 && days > 0
    ? Math.round(totalCalories / (activeMemberCount * days))
    : 0;
  return { totalCalories, activeMemberCount, score };
}
