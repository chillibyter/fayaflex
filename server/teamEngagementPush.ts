import cron from "node-cron";
import { and, eq, lte, gte, sql } from "drizzle-orm";
import { db } from "./db";
import { globalChallenges } from "../shared/schema";
import { standings } from "./globalChallengeRoutes";
import { endCutoff, sastToday } from "./globalChallengeLogic";
import { sendPushToUser } from "./pushService";
import { engagementWindow } from "./pushCadence";
import { deadlineMinutes, closeRankGap } from "./engagementRules";
import { buildEngagementNotification } from "./engagementTemplates";

let running = false;
export async function runTeamEngagement(now = new Date()) {
  if (running || !engagementWindow(now).allowed) return;
  running = true;
  try {
    const day = sastToday(now);
    const challenges = await db.select().from(globalChallenges).where(and(
      eq(globalChallenges.status, "published"), lte(globalChallenges.startDate, day), gte(globalChallenges.endDate, day)));
    // Deadline messages take priority over optional rank/activity nudges.
    for (const challenge of challenges) {
      const remaining = endCutoff(challenge.endDate).getTime() - now.getTime();
      const { scores } = await db.transaction(tx => standings(tx, challenge, now));
      for (let i = 0; i < scores.individuals.length; i++) {
        const member = scores.individuals[i];
        const minutes = deadlineMinutes(remaining);
        if (minutes !== null) {
          await sendPushToUser(member.userId, buildEngagementNotification({
            type: "challengeDeadline", challengeId: challenge.id, challengeName: challenge.title,
            minutes, key: `deadline:${challenge.id}`,
          }));
        } else if (now.getUTCHours() + 2 >= 12 && remaining > 125*60000 && member.calories > 0) {
          const cue = closeRankGap(scores.individuals,i);
          if (cue) {
            await sendPushToUser(member.userId, buildEngagementNotification({
              type: "closeRank", challengeId: challenge.id, challengeName: challenge.title,
              gap: cue.gap, rank: cue.rank, key: `gap:${challenge.id}:${day}`,
            }));
          }
        }
      }
    }
    // New positive rows for TODAY only. A daily health row is not necessarily
    // a workout, so copy says activity; historical imports never qualify.
    const peers = await db.execute(sql`
      SELECT DISTINCT recipient.user_id AS recipient, sender.user_id AS actor,
        t.id AS team, t.name AS team_name
      FROM activities a JOIN team_members sender ON sender.user_id=a.user_id
      JOIN team_members recipient ON recipient.team_id=sender.team_id AND recipient.user_id<>sender.user_id
      JOIN teams t ON t.id=sender.team_id
      WHERE a.date=${day}::date AND (a.calories>0 OR a.steps>0)
        AND a.created_at >= ${new Date(now.getTime()-10*60000).toISOString()}::timestamptz AT TIME ZONE 'UTC'
        AND a.created_at <= ${now.toISOString()}::timestamptz AT TIME ZONE 'UTC'
      ORDER BY recipient,team,actor LIMIT 1000`);
    for (const p of peers.rows as any[]) {
      await sendPushToUser(p.recipient, buildEngagementNotification({
        type: "teammateActivity", teamId: p.team, teamName: p.team_name,
        key: `teammate:${p.team}:${p.actor}:${day}`,
      }));
    }
  } finally { running = false; }
}

export function startTeamEngagementPush() {
  // Never contact real members from preview/test environments.
  if (process.env.NODE_ENV !== "production") return;
  cron.schedule("*/5 * * * *", () => {
    void runTeamEngagement().catch(() => console.error("[TeamEngagement] Review failed; no automatic retry of claimed sends"));
  }, { timezone: "Africa/Johannesburg" });
}
