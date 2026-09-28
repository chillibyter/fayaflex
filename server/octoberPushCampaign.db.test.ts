import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { eq } from "drizzle-orm";
import ws from "ws";
import * as schema from "../shared/schema";

// Opt-in isolated development database only; the provider is always mocked.
const allowed = process.env.PUSH_CAMPAIGN_DB_INTEGRATION_TEST === "1" &&
  process.env.PUSH_CAMPAIGN_TEST_DB_IS_DEV === "true" &&
  !!process.env.PUSH_CAMPAIGN_TEST_DATABASE_URL &&
  process.env.NODE_ENV !== "production" &&
  process.env.PUSH_CAMPAIGN_TEST_DATABASE_URL !== process.env.PRODUCTION_DATABASE_URL;
neonConfig.webSocketConstructor = ws;

test("native audience, atomic claims, inbox, preference changes, ambiguous attempts and cancellation", { skip: !allowed }, async () => {
  const name = `push_campaign_it_${randomBytes(8).toString("hex")}`;
  const url = process.env.PUSH_CAMPAIGN_TEST_DATABASE_URL!;
  const admin = new Pool({ connectionString: url, max: 1 });
  const pool = new Pool({ connectionString: url, max: 5, options: `-c search_path=${name},public` });
  const store = drizzle({ client: pool, schema });
  const env = { NODE_ENV: "production", CHALLENGE_PUSH_CAMPAIGN_ENABLED: "true" };
  const due = new Date("2026-09-29T08:00:00Z");
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA "${name}"`);
    created = true;
    await admin.query(`
      CREATE TABLE "${name}".users (LIKE public.users INCLUDING ALL);
      CREATE TABLE "${name}".global_challenges (LIKE public.global_challenges INCLUDING ALL);
      CREATE TABLE "${name}".push_tokens (LIKE public.push_tokens INCLUDING ALL);
      CREATE TABLE "${name}".challenge_push_campaigns (id varchar(100) PRIMARY KEY, scheduled_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, status varchar(24) NOT NULL DEFAULT 'scheduled', snapshot_at timestamptz, last_error text);
      CREATE TABLE "${name}".challenge_push_deliveries (id varchar PRIMARY KEY DEFAULT gen_random_uuid(), campaign_id varchar(100) NOT NULL, user_id varchar NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending', claimed_at timestamptz, finished_at timestamptz, UNIQUE (campaign_id,user_id));
      CREATE TABLE "${name}".app_notifications (LIKE public.app_notifications INCLUDING ALL);
    `);
    process.env.DATABASE_URL ??= url;
    const { OCTOBER_PUSH, initializeOctoberPushCampaign, claimOctoberPush, sendClaimedOctoberPush, cancelOctoberPushCampaign } = await import("./octoberPushCampaign");
    const ids = Array.from({ length: 5 }, () => randomUUID());
    for (let i = 0; i < ids.length; i++) await store.insert(schema.users).values({ id: ids[i], username: `test_${i}`, email: `test_${i}@example.invalid` });
    await store.update(schema.users).set({ notificationPrefs: { challengeAnnouncement: false } }).where(eq(schema.users.id, ids[2]));
    for (const [i, platform] of ["ios", "android", "android", "web", "android"].entries())
      await store.insert(schema.pushTokens).values({ id: randomUUID(), userId: ids[i], token: `fake-${i}`, platform });
    await store.insert(schema.globalChallenges).values({
      id: OCTOBER_PUSH.challengeId, createdBy: ids[0], title: "October",
      status: "draft", startDate: "2026-10-01", endDate: "2026-10-14",
    });
    await initializeOctoberPushCampaign(store, env);
    assert.equal(await claimOctoberPush(due, store, env), null); // unpublished
    await store.update(schema.globalChallenges).set({ status: "published" }).where(eq(schema.globalChallenges.id, OCTOBER_PUSH.challengeId));
    assert.equal(await claimOctoberPush(new Date("2026-09-29T07:59:59Z"), store, env), null);
    const claims = (await Promise.all(Array.from({ length: 3 }, () => claimOctoberPush(due, store, env)))).filter(Boolean);
    assert.equal(claims.length, 3); // web-only and opted-out excluded
    assert.equal(new Set(claims.map(c => c!.userId)).size, 3);
    const sent: string[] = [];
    const sender = async (tokens: Array<{ platform: string }>, payload: { url?: string }) => {
      sent.push(...tokens.map(t => t.platform));
      assert.equal(payload.url, OCTOBER_PUSH.url);
    };
    await Promise.all([
      sendClaimedOctoberPush(claims[0]!, sender, store, env, () => due),
      sendClaimedOctoberPush(claims[0]!, sender, store, env, () => due),
    ]);
    assert.equal(sent.length, 1);
    await store.update(schema.users).set({ notificationPrefs: { challengeAnnouncement: false } }).where(eq(schema.users.id, claims[1]!.userId));
    await sendClaimedOctoberPush(claims[1]!, sender, store, env, () => due);
    assert.equal(sent.length, 1);
    await sendClaimedOctoberPush(claims[2]!, async () => { throw new Error("provider result ambiguous"); }, store, env, () => due);
    await sendClaimedOctoberPush(claims[2]!, sender, store, env, () => due);
    assert.equal(sent.length, 1); // uncertain attempt is never retried
    assert.equal((await store.select().from(schema.appNotifications)).length, 2);
    assert.equal(await claimOctoberPush(due, store, env), null);
    assert.deepEqual(new Set((await store.select().from(schema.challengePushDeliveries)).map(row => row.status)),
      new Set(["sent", "uncertain", "suppressed"]));
    assert.equal(await cancelOctoberPushCampaign(store), "completed");
  } finally {
    await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${name}" CASCADE`);
    await admin.end();
  }
});