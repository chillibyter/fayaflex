import test from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./db";
import { collectTeamEventsInTransaction, readTeamEventSources } from "./teamEventCollector";
import type { EventSource } from "./teamEventLogic";
import { readTeamEventPageInTransaction } from "./teamEventRoutes";

// Explicit opt-in; temporary tables shadow real tables on this transaction's
// connection. ROLLBACK removes all fixtures, including on assertion failure.
test("collector persistence, retry deduplication, rollback and real source SQL", {
  skip: process.env.TEAM_EVENTS_DB_TEST !== "1",
}, async () => {
  const rollback = new Error("ROLLBACK_FIXTURES");
  try {
    await db.transaction(async tx => {
      for (const table of ["team_feed_events", "team_event_observations", "teams", "team_members",
        "personal_bests", "challenges", "global_challenges", "global_challenge_entries"]) {
        // Identifiers come only from this fixed list, never user input.
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP`));
      }
      const start = new Date("2026-11-22T08:00:00Z");
      const later = new Date("2026-11-22T09:00:00Z");
      await tx.execute(sql`INSERT INTO teams(id, name, owner_id, invite_code) VALUES ('team', 'Test team', 'member', 'test-event-code')`);
      await tx.execute(sql`INSERT INTO team_members(id, team_id, user_id, joined_at) VALUES ('membership', 'team', 'member', ${later})`);
      await tx.execute(sql`INSERT INTO personal_bests(id, user_id, metric, value, achieved_at)
        VALUES ('record', 'member', 'daily_steps', 100, ${later})`);
      const realSources = await readTeamEventSources(tx, later);
      assert.equal(realSources.length, 2);
      assert.deepEqual(realSources.map(s => s.kind).sort(), ["join", "personal_record"]);
      await tx.execute(sql`INSERT INTO challenges(id, challenger_id, opponent_id, team_id, metric,
        duration_days, start_date, end_date, status, responded_at)
        VALUES ('duel', 'member', 'peer', 'team', 'steps', 7, '2026-11-22', '2026-11-28', 'active', ${later})`);
      await tx.execute(sql`INSERT INTO global_challenges(id, title, start_date, end_date, status, created_by, created_at)
        VALUES ('global', 'Team challenge', '2026-11-22', '2026-11-22', 'finalized', 'member', ${start}),
          ('draft', 'Private draft', '2026-11-22', '2026-11-28', 'draft', 'member', ${start}),
          ('future', 'Future', '2026-12-01', '2026-12-07', 'published', 'member', ${start})`);
      for (const challengeId of ["global", "draft", "future"]) {
        await tx.execute(sql`INSERT INTO global_challenge_entries(challenge_id, user_id, team_id, user_name)
          VALUES (${challengeId}, 'member', 'team', 'Test member')`);
      }
      const withChallenges = await readTeamEventSources(tx, later);
      assert.equal(withChallenges.filter(s => s.kind === "challenge_start").length, 2);
      assert.ok(!withChallenges.some(s => s.key.includes("draft") || s.key.includes("future")));

      const seed: EventSource = { key: "rank:challenge:team", value: 4, teamId: "team", actorId: null,
        kind: "rank_change", title: "Rank", detail: "Challenge", occurredAt: start };
      const baseline = await collectTeamEventsInTransaction(tx, start, async () => [seed]);
      assert.equal(baseline.inserted, 0);
      const sources = [...realSources, { ...seed, value: 2, occurredAt: later },
        { ...seed, key: "challenge:global:one", kind: "challenge_start" as const, value: 1, occurredAt: later }];
      assert.equal((await collectTeamEventsInTransaction(tx, later, async () => sources)).inserted, 4);
      assert.equal((await collectTeamEventsInTransaction(tx, later, async () => sources)).inserted, 0);
      const stored = await tx.execute(sql`SELECT kind FROM team_feed_events`);
      assert.equal(stored.rows.length, 4);
      assert.equal(await readTeamEventPageInTransaction(tx, "outsider", { teamId: "team", limit: 2 }), null);
      assert.equal(await readTeamEventPageInTransaction(tx, "member", { teamId: "unknown", limit: 2 }), null);
      const page = await readTeamEventPageInTransaction(tx, "member", { teamId: "team", limit: 2 });
      assert.equal(page!.events.length, 2);
      assert.ok(page!.nextCursor);
      const next = await readTeamEventPageInTransaction(tx, "member", {
        teamId: "team", limit: 2, ...page!.nextCursor!,
      });
      assert.equal(next!.events.length, 2);
      assert.equal(next!.nextCursor, null);
      assert.equal(new Set([...page!.events, ...next!.events].map(e => e.id)).size, 4);
      await tx.execute(sql`UPDATE teams SET status = 'archived' WHERE id = 'team'`);
      assert.equal(await readTeamEventPageInTransaction(tx, "member", { teamId: "team", limit: 2 }), null);
      await tx.execute(sql`UPDATE teams SET status = 'active' WHERE id = 'team'`);
      // A nested savepoint proves a failed collection leaves neither events nor
      // observation updates, so the next successful collection can retry.
      await assert.rejects(tx.transaction(async inner => {
        await collectTeamEventsInTransaction(inner, later, async () => [{ ...seed, value: 1, occurredAt: later }]);
        throw new Error("write failed");
      }), /write failed/);
      assert.equal((await collectTeamEventsInTransaction(tx, later,
        async () => [{ ...seed, value: 1, occurredAt: later }])).inserted, 1);
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await pool.end();
  }
});
