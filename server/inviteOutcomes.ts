import { sql } from "drizzle-orm";
import type { db } from "./db";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// u is the actor in each query. Exclude reserved test domains without guessing by name.
const participant =
  () => sql`NOT u.is_platform_owner AND u.id <> ${process.env.FAYAFLEX_OWNER_USER_ID?.trim() || ""}
 AND u.email !~* '@(example[.](com|org|net)|[^@]+[.](test|invalid))$'`;

export async function recordAcceptance(tx: Tx, membership: string) {
  await tx.execute(sql`INSERT INTO invite_acceptances(membership_id)
    SELECT m.id FROM team_members m JOIN users u ON u.id=m.user_id
    WHERE m.id=${membership} AND ${participant()} ON CONFLICT (membership_id) DO NOTHING`);
}

export async function linkComposerPost(tx: Tx, post: string) {
  await tx.execute(sql`INSERT INTO invite_posts(post_id,acceptance_id)
    SELECT p.id,a.id FROM feed_posts p JOIN team_members m ON m.user_id=p.user_id
    JOIN invite_acceptances a ON a.membership_id=m.id
    JOIN teams t ON t.id=m.team_id AND t.status='active'
    WHERE p.id=${post} AND a.replied_at IS NULL AND a.accepted_at<=statement_timestamp()
    AND a.accepted_at>statement_timestamp()-interval '168 hours' ON CONFLICT DO NOTHING`);
}

export async function recordFirstReply(tx: Tx, comment: string) {
  // The guarded update serializes competing replies. Re-check the exact membership,
  // not merely the same account (a leave/rejoin is a different invitation).
  await tx.execute(sql`UPDATE invite_acceptances a SET replied_at=statement_timestamp()
    FROM invite_posts ip JOIN feed_post_comments c ON c.post_id=ip.post_id
    JOIN users u ON u.id=c.user_id JOIN feed_posts p ON p.id=c.post_id
    JOIN team_members author ON author.user_id=p.user_id
    JOIN team_members peer ON peer.team_id=author.team_id AND peer.user_id=c.user_id
    JOIN teams t ON t.id=peer.team_id AND t.status='active'
    WHERE ip.acceptance_id=a.id AND a.membership_id=author.id AND c.id=${comment}
    AND c.user_id<>p.user_id AND ${participant()} AND a.replied_at IS NULL
    AND a.accepted_at<=statement_timestamp() AND a.accepted_at>statement_timestamp()-interval '168 hours'`);
}

// The three most recent complete SAST weeks plus this week. Attribute replies
// to the acceptance cohort, including when received the following week.
export function inviteReportQuery(asOf: Date) {
  return sql`WITH bounds AS (SELECT ${asOf.toISOString()}::timestamptz AS cutoff,
    (SELECT min(accepted_at) FROM invite_acceptances) AS first_seen),
    weeks AS (SELECT cutoff,first_seen,
      (date_trunc('week',cutoff AT TIME ZONE 'Africa/Johannesburg') - n*interval '7 days') AT TIME ZONE 'Africa/Johannesburg' AS lo
      FROM bounds CROSS JOIN generate_series(0,3) n)
    SELECT to_char(lo AT TIME ZONE 'Africa/Johannesburg','YYYY-MM-DD') AS week,
      CASE WHEN first_seen IS NULL OR first_seen>=lo+interval '168 hours' THEN 'unavailable'
        WHEN first_seen>lo OR cutoff<lo+interval '168 hours' THEN 'partial'
        WHEN cutoff<lo+interval '336 hours' THEN 'pending' ELSE 'complete' END AS status,
      count(a.id)::int AS accepted, count(a.replied_at) FILTER(WHERE a.replied_at<cutoff)::int AS replied
    FROM weeks LEFT JOIN invite_acceptances a ON a.accepted_at>=lo AND a.accepted_at<least(cutoff,lo+interval '168 hours')
    GROUP BY lo,cutoff,first_seen ORDER BY lo DESC`;
}
