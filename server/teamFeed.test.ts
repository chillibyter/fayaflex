import test, { after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./db";
import { authorizeReaction, FeedAuthorNotVisible, feedQuery, readFeedKeys, reactionSummaries, saveReaction, teamFeedHandlers } from "./teamFeedRoutes";
import { feedPostSchema } from "../shared/teamEvents";
import { officialAnnouncementIds } from "../shared/timelineAnnouncement";

after(async () => { await pool.end(); });
function response() {
  return { code: 200, body: null as any,
    setHeader() {}, status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; } };
}
test("feed validates bounded, paired cursor fields", () => {
  for (const query of [{ limit: 51 }, { limit: -1 }, { before: "2026-11-22T12:00:00Z" },
    { beforeKey: "post:x" }, { before: "2026-11-22T12:00:00Z", beforeKey: "wrong" }]) {
    assert.equal(feedQuery.safeParse(query).success, false);
  }
  assert.equal(feedQuery.parse({}).limit, 12);
});
test("anonymous requests never call storage", async () => {
  const handlers = teamFeedHandlers(async () => { throw new Error("must not run"); },
    async () => { throw new Error("must not run"); });
  for (const handler of [handlers.get, handlers.put]) {
    const res = response();
    await handler({ query: {}, params: {}, body: {} } as any, res as any);
    assert.equal(res.code, 401);
  }
});
test("reaction handler validates input, scopes identity and refuses inaccessible targets", async () => {
  let calls = 0;
  const handlers = teamFeedHandlers(undefined, async (viewer, type, id, reaction) => {
    calls++; assert.equal(viewer, "viewer"); assert.equal(type, "event");
    assert.equal(id, "target"); assert.equal(reaction, "clap"); return null;
  });
  for (const body of [{ reaction: "like" }, { reaction: "clap", userId: "victim" }, {}]) {
    const res = response();
    await handlers.put({ user: { id: "viewer" }, params: { type: "event", id: "target" }, body } as any, res as any);
    assert.equal(res.code, 400);
  }
  assert.equal(calls, 0);
  const res = response();
  await handlers.put({ user: { id: "viewer" }, params: { type: "event", id: "target" },
    body: { reaction: "clap" } } as any, res as any);
  assert.equal(res.code, 403); assert.equal(calls, 1);
});
test("personal feed for a non-teammate is refused without detail", async () => {
  const handlers = teamFeedHandlers(async (viewer, query) => {
    assert.equal(viewer, "viewer"); assert.equal(query.author, "stranger");
    throw new FeedAuthorNotVisible();
  });
  const res = response();
  await handlers.get({ user: { id: "viewer" }, query: { author: "stranger" } } as any, res as any);
  assert.equal(res.code, 403);
});
test("upstream failures are explicit and never disclose database details", async () => {
  const handlers = teamFeedHandlers(async () => { throw new Error("private SQL"); },
    async () => { throw new Error("private SQL"); });
  for (const [handler, req] of [[handlers.get, { user: { id: "u" }, query: {} }],
    [handlers.put, { user: { id: "u" }, params: { type: "post", id: "p" }, body: { reaction: null } }]] as const) {
    const res = response();
    await handler(req as any, res as any);
    assert.equal(res.code, 503);
    assert.ok(!JSON.stringify(res.body).includes("private SQL"));
  }
});
test("post wire schema retains route privacy and excludes private user properties", () => {
  const post = feedPostSchema.parse({ id: "p", userId: "u", content: "Hi", createdAt: "2026-11-22T12:00:00Z",
    user: { id: "u", username: "Name", email: "private", password: "private" },
    likeCount: 5, commentCount: 2, likedByMe: false, routePrivacy: "hidden", routePolyline: null });
  assert.equal(post.routePrivacy, "hidden");
  assert.equal("email" in post.user, false);
  assert.equal("password" in post.user, false);
});

test("database: ordered mixed pagination, access controls, idempotent reactions and constraints", {
  skip: process.env.TEAM_FEED_DB_TEST !== "1",
}, async () => {
  const rollback = new Error("ROLLBACK_FIXTURES");
  try {
    await db.transaction(async tx => {
      for (const table of ["teams", "team_members", "feed_posts", "team_feed_events", "team_feed_reactions"]) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES INCLUDING CONSTRAINTS) ON COMMIT DROP`));
      }
      const time = new Date("2026-11-22T12:00:00Z");
      await tx.execute(sql`INSERT INTO teams(id, name, owner_id, invite_code)
        VALUES ('team', 'Team', 'viewer', 'one'), ('private', 'Other', 'stranger', 'two')`);
      await tx.execute(sql`INSERT INTO team_members(team_id, user_id)
        VALUES ('team', 'viewer'), ('team', 'peer'), ('private', 'stranger')`);
      await tx.execute(sql`INSERT INTO feed_posts(id, user_id, content, created_at)
        VALUES ('own', 'viewer', 'Mine', ${time}), ('peer', 'peer', 'Peer', ${time}),
          ('private', 'stranger', 'Private', ${time}), (${officialAnnouncementIds[0]}, 'stranger', 'Official', ${time})`);
      await tx.execute(sql`INSERT INTO team_feed_events(id, event_key, team_id, kind, title, detail, occurred_at)
        VALUES ('event', 'event-one', 'team', 'join', 'Join', 'Team', ${time}),
          ('private', 'event-two', 'private', 'join', 'Private', 'Team', ${time})`);
      // PostgreSQL defaults can include microseconds, unlike JavaScript Dates.
      // Cursor ordering must use the same precision as the wire timestamp.
      await tx.execute(sql`UPDATE feed_posts SET created_at = '2026-11-22T12:00:00.000500'::timestamp`);
      await tx.execute(sql`UPDATE team_feed_events SET occurred_at = '2026-11-22T12:00:00.000700'::timestamp`);
      const first = await readFeedKeys(tx, "viewer", { limit: 2 });
      assert.equal(first.length, 3); // two plus lookahead
      const second = await readFeedKeys(tx, "viewer", { limit: 2,
        before: new Date(first[1].occurred_at).toISOString(), beforeKey: first[1].sort_key });
      const keys = [...first.slice(0, 2), ...second].map(row => row.sort_key);
      assert.equal(new Set(keys).size, 4);
      assert.ok(keys.includes("event:event") && keys.includes("post:own") && keys.includes("post:peer"));
      assert.ok(!keys.some(key => key.endsWith(":private")));
      const mine = await readFeedKeys(tx, "viewer", { limit: 10, author: "viewer" });
      assert.deepEqual(mine.map(row => row.sort_key), ["post:own"]);
      const peerOnly = await readFeedKeys(tx, "viewer", { limit: 10, author: "peer" });
      assert.deepEqual(peerOnly.map(row => row.sort_key), ["post:peer"]);
      await assert.rejects(readFeedKeys(tx, "viewer", { limit: 10, author: "stranger" }), FeedAuthorNotVisible);
      assert.equal(await authorizeReaction(tx, "viewer", "post", "private"), false);
      assert.equal(await authorizeReaction(tx, "viewer", "event", "private"), false);
      assert.equal(await authorizeReaction(tx, "solo", "post", officialAnnouncementIds[0]), true);
      assert.equal(await saveReaction(tx, "solo", "event", "event", "fire"), null);
      for (const type of ["post", "event"] as const) {
        const id = type === "post" ? "peer" : "event";
        assert.equal((await saveReaction(tx, "viewer", type, id, "strong"))!.changed, true);
        assert.equal((await saveReaction(tx, "viewer", type, id, "strong"))!.changed, false);
        const switched = (await saveReaction(tx, "viewer", type, id, "fire"))!;
        assert.deepEqual(switched, { changed: true, counts: { strong: 0, fire: 1, clap: 0 }, selection: "fire" });
        await saveReaction(tx, "peer", type, id, "clap");
        const removed = (await saveReaction(tx, "viewer", type, id, null))!;
        assert.deepEqual(removed, { changed: true, counts: { strong: 0, fire: 0, clap: 1 }, selection: null });
        assert.deepEqual(await saveReaction(tx, "viewer", type, id, null), { ...removed, changed: false });
      }
      const summaries = await reactionSummaries(tx, "peer", ["peer"], ["event"]);
      assert.equal(summaries.get("post:peer")!.selection, "clap");
      assert.equal(summaries.get("event:event")!.selection, "clap");
      await assert.rejects(tx.transaction(inner => inner.execute(sql`
        INSERT INTO team_feed_reactions(user_id, post_id, event_id, reaction) VALUES ('x', 'peer', 'event', 'fire')
      `)));
      await assert.rejects(tx.transaction(inner => inner.execute(sql`
        INSERT INTO team_feed_reactions(user_id, post_id, reaction) VALUES ('x', 'peer', 'like')
      `)));
      await tx.execute(sql`DELETE FROM team_members WHERE user_id = 'viewer'`);
      assert.equal(await authorizeReaction(tx, "viewer", "post", "peer"), false);
      assert.equal(await authorizeReaction(tx, "viewer", "event", "event"), false);
      assert.equal(await saveReaction(tx, "viewer", "event", "event", "strong"), null);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
