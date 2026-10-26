import { sql } from "drizzle-orm";

/** Existing tables only: no inferred app opens, payouts, or acquisition costs. */
export function growthReviewQuery(configuredOwner: string, asOf: Date) {
  return sql`
    WITH bounds AS (
      SELECT (${asOf.toISOString()}::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date AS today,
        ${asOf.toISOString()}::timestamptz AS moment
    ), members AS (
      SELECT id, created_at FROM users
      WHERE is_platform_owner IS NOT TRUE AND id <> ${configuredOwner}
    ), positive AS (
      SELECT a.* FROM activities a JOIN members m ON m.id=a.user_id, bounds b
      WHERE (a.calories>0 OR a.steps>0) AND a.date<=b.today
    ), current_members AS (
      SELECT DISTINCT user_id FROM positive,bounds WHERE date>=today-29
    ), previous_members AS (
      SELECT DISTINCT user_id FROM positive,bounds WHERE date>=today-59 AND date<today-29
    ), team_health AS (
      SELECT t.id AS "teamId",t.name,count(DISTINCT m.id)::int AS members,
        count(DISTINCT p.user_id)::int AS "activeMembers"
      FROM teams t LEFT JOIN team_members tm ON tm.team_id=t.id
      LEFT JOIN members m ON m.id=tm.user_id
      LEFT JOIN current_members p ON p.user_id=m.id
      GROUP BY t.id,t.name
    ), first_value AS (
      SELECT m.id,min(coalesce(p.updated_at,p.created_at)) AS evidence_at
      FROM members m JOIN positive p ON p.user_id=m.id
      WHERE p.date >= ((m.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Johannesburg')::date
        AND coalesce(p.updated_at,p.created_at)>=m.created_at
      GROUP BY m.id
    ), weeks AS (
      SELECT date_trunc('week',d)::date AS week FROM bounds,
        generate_series(today-55,today,interval '1 day') d GROUP BY 1
    )
    SELECT json_build_object(
      'asOf',${asOf.toISOString()}::text, 'timezone','Africa/Johannesburg',
      'overview',json_build_object(
        'accounts',(SELECT count(*) FROM members),
        'withActivity',(SELECT count(DISTINCT user_id) FROM positive),
        'connected',(SELECT count(DISTINCT d.user_id) FROM device_connections d JOIN members m ON m.id=d.user_id WHERE d.is_connected),
        'active7',(SELECT count(DISTINCT user_id) FROM positive,bounds WHERE date>=today-6),
        'active30',(SELECT count(*) FROM current_members),
        'prior30',(SELECT count(*) FROM previous_members),
        'returning30',(SELECT count(*) FROM current_members JOIN previous_members USING(user_id)),
        'eligible24h',(SELECT count(*) FROM members,bounds WHERE created_at <= (moment AT TIME ZONE 'UTC')-interval '24 hours'),
        'firstValue24h',(SELECT count(*) FROM members m JOIN first_value f ON f.id=m.id,bounds
          WHERE m.created_at <= (moment AT TIME ZONE 'UTC')-interval '24 hours'
          AND f.evidence_at<=m.created_at+interval '24 hours'),
        'teams',(SELECT count(*) FROM team_health),
        'soloTeams',(SELECT count(*) FROM team_health WHERE members=1),
        'posts30',(SELECT count(*) FROM feed_posts f JOIN members m ON m.id=f.user_id,bounds WHERE f.created_at >= (today-29)::timestamp-interval '2 hours' AND f.created_at<=moment AT TIME ZONE 'UTC'),
        'likes30',(SELECT count(*) FROM feed_post_likes f JOIN members m ON m.id=f.user_id,bounds WHERE f.created_at >= (today-29)::timestamp-interval '2 hours' AND f.created_at<=moment AT TIME ZONE 'UTC'),
        'comments30',(SELECT count(*) FROM feed_post_comments f JOIN members m ON m.id=f.user_id,bounds WHERE f.created_at >= (today-29)::timestamp-interval '2 hours' AND f.created_at<=moment AT TIME ZONE 'UTC')
      ),
      'weekly',(SELECT coalesce(json_agg(x ORDER BY x.week),'[]'::json) FROM
        (SELECT w.week::text AS week,count(DISTINCT p.user_id)::int AS members FROM weeks w
         LEFT JOIN positive p ON p.date>=w.week AND p.date<w.week+7 GROUP BY w.week) x),
      'teamHealth',(SELECT coalesce(json_agg(t ORDER BY t."activeMembers",t.members,t.name),'[]'::json) FROM team_health t),
      'deliveries',(SELECT coalesce(json_agg(x),'[]'::json) FROM
        (SELECT status,count(*)::int AS count FROM email_campaign_deliveries GROUP BY status) x)
    ) AS report`;
}

export function activationProgressQuery(userId: string) {
  return sql`
    SELECT
      EXISTS(SELECT 1 FROM activities a JOIN users u ON u.id=a.user_id
        WHERE a.user_id=${userId} AND (a.calories>0 OR a.steps>0)
        AND a.date>=((u.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Johannesburg')::date
        AND a.date<=(now() AT TIME ZONE 'Africa/Johannesburg')::date) AS "hasMeaningfulActivity",
      EXISTS(SELECT 1 FROM device_connections WHERE user_id=${userId} AND is_connected) AS "healthConnected",
      EXISTS(SELECT 1 FROM team_members WHERE user_id=${userId}) AS "teamJoined",
      (SELECT count(DISTINCT peer.user_id)::int FROM team_members own
       JOIN team_members peer ON peer.team_id=own.team_id AND peer.user_id<>own.user_id
       JOIN activities a ON a.user_id=peer.user_id
       WHERE own.user_id=${userId} AND (a.calories>0 OR a.steps>0)
       AND a.date BETWEEN (now() AT TIME ZONE 'Africa/Johannesburg')::date-6
                      AND (now() AT TIME ZONE 'Africa/Johannesburg')::date) AS "activeTeammates"`;
}

export const growthLimitations = [
  "Platform-owner accounts are excluded from member/activity/social counts. Other test or duplicate accounts are not automatically identifiable.",
  "Activity is recorded positive calories or steps, not an app open, verified calorie accuracy, or app-retention rate. Imported history can change these counts.",
  "First value within 24h is a conservative current-row proxy using its last persisted timestamp; later updates can erase early evidence. Pre-signup activity dates are excluded. It is not a historical conversion ledger.",
  "Weekly rows at the edges of the 56-day period, including the current week, can be partial. Compare complete weeks only.",
  "Email statuses are all-time campaign records: sent is not inbox delivery and uncertain must not be automatically retried.",
  "Teams include all stored teams; membership counts exclude owners. Active teammates have positive activity in the last 30 days on this review.",
  "App-open D7/D30 retention, crash-free sessions, source-device reconciliation, ad costs, revenue and payout confirmation are not measured here.",
];
