import { sql } from "drizzle-orm";
import { db } from "./db";
import { appNotifications, pushEngagementClaims } from "../shared/schema";

export const engagementTypes = new Set(["dailyReminder", "rankChange", "teammateActivity", "closeRank", "challengeDeadline"]);
export const ENGAGEMENT_DAILY_LIMIT = 2;
export function cadenceBlocked(row: { today: unknown; recent: unknown; duplicate: unknown }) {
  const count = Number(row.today);
  return !Number.isSafeInteger(count) || count < 0 ||
    count >= ENGAGEMENT_DAILY_LIMIT || row.recent === true || row.duplicate === true;
}
export function engagementWindow(now = new Date()) {
  const local = new Date(now.getTime() + 2 * 3600000);
  const day = local.toISOString().slice(0, 10);
  return { day, allowed: local.getUTCHours() >= 8 && local.getUTCHours() < 22,
    dayStart: new Date(`${day}T00:00:00+02:00`) };
}

/** Reserve before contacting providers. Failed/uncertain sends consume cadence
 * and are not retried. Advisory lock serializes concurrent scheduler instances.
 * Separate delivery claims survive inbox deletion. Existing inbox history is
 * adopted under the same lock, so rollout does not reset known prior sends.
 */
export async function reserveEngagement(userId: string, payload: {
  type: string; title: string; body: string; url?: string; data?: Record<string, string>;
}, now = new Date(), database: Pick<typeof db, "transaction"> = db) {
  const window = engagementWindow(now);
  if (!window.allowed || !engagementTypes.has(payload.type)) return false;
  const key = payload.data?.engagementKey || `${payload.type}:${window.day}`;
  return database.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`engagement:${userId}`}))`);
    await tx.execute(sql`
      INSERT INTO push_engagement_claims (id,user_id,type,engagement_key,reserved_at)
      SELECT id,user_id,type,coalesce(data->>'engagementKey',type || ':' ||
        ((created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Johannesburg')::date::text),created_at
      FROM app_notifications WHERE user_id=${userId}
        AND type IN ('dailyReminder','rankChange','teammateActivity','closeRank','challengeDeadline')
      ON CONFLICT (id) DO NOTHING`);
    if (payload.type !== "challengeDeadline") {
      // Leave room for the final reminder instead of spending its cadence slot
      // on a routine nudge in the hours immediately before it.
      const due = await tx.execute(sql`
        SELECT 1 FROM global_challenge_entries e JOIN global_challenges c ON c.id=e.challenge_id
        JOIN users u ON u.id=e.user_id
        WHERE e.user_id=${userId} AND c.status='published'
          AND coalesce((u.notification_prefs->>'challengeDeadline')::boolean,true)
          AND ((c.end_date+1)::timestamp AT TIME ZONE 'Africa/Johannesburg')
              BETWEEN ${now.toISOString()}::timestamptz AND ${now.toISOString()}::timestamptz+interval '6 hours'
        LIMIT 1`);
      if (due.rows.length) return false;
    }
    const result = await tx.execute(sql`
      SELECT count(*) FILTER (WHERE reserved_at >= ${window.dayStart.toISOString()}::timestamptz AT TIME ZONE 'UTC')::int AS today,
        bool_or(reserved_at > ${new Date(now.getTime()-4*3600000).toISOString()}::timestamptz AT TIME ZONE 'UTC') AS recent,
        bool_or(engagement_key=${key}) AS duplicate
      FROM push_engagement_claims WHERE user_id=${userId}`);
    const row = result.rows[0];
    if (cadenceBlocked(row as any)) return false;
    const [claim] = await tx.insert(pushEngagementClaims).values({
      userId, type: payload.type, engagementKey: key, reservedAt: now,
    }).returning({ id: pushEngagementClaims.id });
    await tx.insert(appNotifications).values({
      id: claim.id,
      userId, type: payload.type, title: payload.title, body: payload.body,
      link: payload.url ?? null, data: { ...payload.data, engagementKey: key }, createdAt: now,
    });
    return true;
  });
}
