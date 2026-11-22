import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { db, pool } from "./db";
import { users, appNotifications, pushEngagementClaims } from "../shared/schema";
import { reserveEngagement } from "./pushCadence";

after(async () => { await pool.end(); });
const enabled = process.env.PUSH_CADENCE_DB_TEST === "1" && process.env.NODE_ENV !== "production";
const payload = (key: string, type = "teammateActivity") => ({
  type, title: "Test only", body: "No provider is contacted", url: "/teams/test", data: { engagementKey: key },
});

test("real concurrent reservations stay capped at two after inbox deletion", { skip: !enabled }, async () => {
  const id = `cadence-test-${randomUUID()}`;
  // Only this synthetic account is committed, to exercise independent database
  // connections. No tokens or providers; finally removes all its fixture data.
  await db.insert(users).values({ id, username: id, email: `${id}@example.invalid` });
  try {
    assert.equal(await reserveEngagement(id, payload("morning"), new Date("2026-11-22T06:00:00Z")), true);
    const results = await Promise.all([
      reserveEngagement(id, payload("midday-a", "closeRank"), new Date("2026-11-22T10:00:00Z")),
      reserveEngagement(id, payload("midday-b", "dailyReminder"), new Date("2026-11-22T10:00:00Z")),
    ]);
    assert.equal(results.filter(Boolean).length, 1);
    await db.delete(appNotifications).where(eq(appNotifications.userId, id));
    assert.equal(await reserveEngagement(id, payload("afternoon", "challengeDeadline"),
      new Date("2026-11-22T14:00:00Z")), false);
    assert.equal((await db.select().from(pushEngagementClaims).where(eq(pushEngagementClaims.userId, id))).length, 2);
    // A reserved send is consumed even if no provider ever delivers it.
    assert.equal(await reserveEngagement(id, payload("morning"), new Date("2026-11-23T06:00:00Z")), false);
    assert.equal(await reserveEngagement(id, payload("next-day"), new Date("2026-11-23T06:00:00Z")), true);
  } finally {
    await db.delete(users).where(eq(users.id, id));
  }
});

test("legacy inbox adoption, cooldown, deadline priority and claim atomicity", { skip: !enabled }, async () => {
  const rollback = new Error("ROLLBACK_FIXTURES");
  try {
    await db.transaction(async tx => {
      for (const table of ["push_engagement_claims", "app_notifications", "global_challenge_entries", "global_challenges", "users"]) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP`));
      }
      const database = { transaction: (fn: (transaction: typeof tx) => Promise<boolean>) => fn(tx) } as any;
      await tx.execute(sql`INSERT INTO users(id,username,email) VALUES ('legacy','legacy','legacy@example.invalid'),
        ('deadline','deadline','deadline@example.invalid'),('atomic','atomic','atomic@example.invalid')`);
      await tx.execute(sql`INSERT INTO app_notifications(user_id,type,title,body,created_at)
        VALUES ('legacy','dailyReminder','Old','Old','2026-11-22T06:00:00'),
          ('legacy','rankChange','Old','Old','2026-11-22T10:00:00')`);
      assert.equal(await reserveEngagement("legacy", payload("third"), new Date("2026-11-22T14:00:00Z"), database), false);
      await tx.execute(sql`DELETE FROM app_notifications WHERE user_id='legacy'`);
      assert.equal(await reserveEngagement("legacy", payload("third"), new Date("2026-11-22T18:00:00Z"), database), false);
      const claims = await tx.execute(sql`SELECT count(*)::int AS count FROM push_engagement_claims WHERE user_id='legacy'`);
      assert.equal(claims.rows[0].count, 2);
      await tx.execute(sql`INSERT INTO global_challenges(id,title,start_date,end_date,status,created_by)
        VALUES ('ending','Ending','2026-11-01','2026-11-22','published','deadline')`);
      await tx.execute(sql`INSERT INTO global_challenge_entries(challenge_id,user_id,user_name) VALUES ('ending','deadline','Test')`);
      const deadlineTime = new Date("2026-11-22T19:59:00Z");
      assert.equal(await reserveEngagement("deadline", payload("routine"), deadlineTime, database), false);
      assert.equal(await reserveEngagement("deadline", payload("final", "challengeDeadline"), deadlineTime, database), true);
      assert.equal(await reserveEngagement("atomic", payload("first"), new Date("2026-11-22T06:00:00Z"), database), true);
      assert.equal(await reserveEngagement("atomic", payload("early"), new Date("2026-11-22T09:59:00Z"), database), false);
      // A failed enclosing transaction rolls back both reservation and inbox.
      await assert.rejects(tx.transaction(async inner => {
        const innerDb = { transaction: (fn: (transaction: typeof inner) => Promise<boolean>) => fn(inner) } as any;
        assert.equal(await reserveEngagement("atomic", payload("retry"), new Date("2026-11-22T10:00:00Z"), innerDb), true);
        throw new Error("failed transaction");
      }), /failed transaction/);
      assert.equal(await reserveEngagement("atomic", payload("retry"), new Date("2026-11-22T10:00:00Z"), database), true);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
