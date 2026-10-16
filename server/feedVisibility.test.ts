import test from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./db";
import { visibleFeedPosts } from "./feedVisibility";
import { TIMELINE_ANNOUNCEMENT, OCTOBER_WINNERS_ANNOUNCEMENT } from "../shared/timelineAnnouncement";

// Read-only CTE fixtures exercise the real PostgreSQL predicate without
// creating accounts, publishing a post, or changing any stored data.
test("global announcement is visible without a team; unrelated owner posts remain hidden; pagination has no duplicate", async () => {
  const fixture = sql`WITH feed_posts(id, user_id, created_at) AS (VALUES
    (${OCTOBER_WINNERS_ANNOUNCEMENT.postId}, 'owner', 5),
    (${TIMELINE_ANNOUNCEMENT.postId}, 'owner', 4),
    ('owner-private', 'owner', 3),
    ('member-post', 'member', 2),
    ('teammate-post', 'teammate', 1))`;
  const solo = await db.execute(sql`${fixture} SELECT id FROM feed_posts WHERE ${visibleFeedPosts(["member"])} ORDER BY created_at DESC`);
  assert.deepEqual(solo.rows.map(r => r.id), [OCTOBER_WINNERS_ANNOUNCEMENT.postId, TIMELINE_ANNOUNCEMENT.postId, "member-post"]);
  const team = await db.execute(sql`${fixture} SELECT id FROM feed_posts WHERE ${visibleFeedPosts(["member", "teammate"])} ORDER BY created_at DESC`);
  assert.deepEqual(team.rows.map(r => r.id), [OCTOBER_WINNERS_ANNOUNCEMENT.postId, TIMELINE_ANNOUNCEMENT.postId, "member-post", "teammate-post"]);
  const ownerTeam = await db.execute(sql`${fixture} SELECT id FROM feed_posts WHERE ${visibleFeedPosts(["member", "owner"])} ORDER BY created_at DESC LIMIT 1 OFFSET 2`);
  assert.deepEqual(ownerTeam.rows.map(r => r.id), ["owner-private"]);
});
test.after(async () => { await pool.end(); });