import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import ws from "ws";
import { and, eq } from "drizzle-orm";
import * as schema from "../shared/schema";
import { OCTOBER_CAMPAIGN, normalizedEmail } from "./octoberCampaignDefinition";

// Opt-in ONLY. Supply a separate, explicitly confirmed development DB URL.
// A throwaway schema and dedicated pool/search_path prevent reading or altering
// any existing dev users, campaign rows, or production recipients.
const allowed = process.env.EMAIL_CAMPAIGN_DB_INTEGRATION_TEST === "1" &&
  process.env.EMAIL_CAMPAIGN_TEST_DB_IS_DEV === "true" &&
  !!process.env.EMAIL_CAMPAIGN_TEST_DATABASE_URL &&
  process.env.NODE_ENV !== "production" &&
  process.env.EMAIL_CAMPAIGN_TEST_DATABASE_URL !== process.env.PRODUCTION_DATABASE_URL;
neonConfig.webSocketConstructor = ws;

test("isolated campaign queue: snapshot, claims, suppressions, cancellation and no resend", { skip: !allowed }, async () => {
  const name = `campaign_it_${randomBytes(8).toString("hex")}`;
  const url = process.env.EMAIL_CAMPAIGN_TEST_DATABASE_URL!;
  const admin = new Pool({ connectionString: url, max: 1 });
  const pool = new Pool({ connectionString: url, max: 5, options: `-c search_path=${name},public` });
  const store = drizzle({ client: pool, schema });
  // Injected values are scoped to this test process. Never change the running
  // server's NODE_ENV and never use the real SMTP transport.
  const env = { NODE_ENV: "production", EMAIL_CAMPAIGNS_ENABLED: "true",
    APP_URL: OCTOBER_CAMPAIGN.origin, ZOHO_EMAIL: "test-sender@example.invalid", ZOHO_APP_PASSWORD: "not-a-real-credential" };
  const before = new Date("2026-09-29T07:59:59Z");
  const due = new Date("2026-09-29T08:00:00Z");
  const fixed = () => due;
  let created = false;
  try {
    await admin.query(`CREATE SCHEMA "${name}"`);
    created = true;
    await admin.query(`
      CREATE TABLE "${name}".users (LIKE public.users INCLUDING ALL);
      CREATE TABLE "${name}".email_campaigns (
        id varchar(100) PRIMARY KEY, subject text NOT NULL,
        scheduled_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
        status varchar(24) NOT NULL DEFAULT 'scheduled',
        snapshot_at timestamptz, last_error text,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE "${name}".email_campaign_deliveries (
        id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
        campaign_id varchar(100) NOT NULL REFERENCES "${name}".email_campaigns(id),
        user_id varchar NOT NULL, email text NOT NULL, username text NOT NULL,
        token_hash varchar(64) UNIQUE, status varchar(20) NOT NULL DEFAULT 'pending',
        claimed_at timestamptz, finished_at timestamptz,
        UNIQUE (campaign_id, email)
      );
      CREATE TABLE "${name}".email_unsubscribes (
        email text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    // db.ts constructs the default (unused) app pool at import time.
    process.env.DATABASE_URL ??= url;
    const { initializeOctoberCampaign, snapshotAndClaim, sendClaimed } = await import("./octoberCampaignWorker");
    const { cancelOctoberCampaign, unsubscribeWithToken } = await import("./octoberCampaignRoutes");
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const emails = [" Alpha@Example.invalid ", "alpha@example.invalid", "beta@example.invalid",
      "suppressed@example.invalid", "gamma@example.invalid"];
    for (let i = 0; i < ids.length; i++) {
      await store.insert(schema.users).values({ id: ids[i], username: `real_username_${i}`, email: emails[i] });
    }
    await store.insert(schema.emailUnsubscribes).values({ email: "suppressed@example.invalid" });

    await initializeOctoberCampaign(store, env);
    await initializeOctoberCampaign(store, env);
    assert.equal((await store.select().from(schema.emailCampaigns)).length, 1);
    assert.equal(await snapshotAndClaim(before, store, env), null);
    assert.equal((await store.select().from(schema.emailCampaignDeliveries)).length, 0);
    const claims = (await Promise.all(Array.from({ length: 3 }, () => snapshotAndClaim(due, store, env))))
      .filter((v): v is NonNullable<typeof v> => !!v);
    assert.equal(claims.length, 3);
    assert.equal(new Set(claims.map(c => c.delivery.id)).size, 3);
    const snap = await store.select().from(schema.emailCampaignDeliveries);
    assert.equal(snap.length, 3); // alpha deduplicated, suppressed excluded
    assert.deepEqual(new Set(snap.map(row => row.email)),
      new Set(["alpha@example.invalid", "beta@example.invalid", "gamma@example.invalid"]));
    assert.ok(snap.every(row => row.username.startsWith("real_username_")));
    const sent: string[] = [];
    const fakeSender = { sendMail: async (options: { to?: string | { address: string } }) => {
      const recipient = typeof options.to === "string" ? options.to : options.to?.address ?? "";
      sent.push(recipient);
      return { accepted: [recipient] };
    } };
    const alpha = claims.find(c => c.delivery.email === "alpha@example.invalid")!;
    const beta = claims.find(c => c.delivery.email === "beta@example.invalid")!;
    const gamma = claims.find(c => c.delivery.email === "gamma@example.invalid")!;
    await sendClaimed(alpha, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1);
    await sendClaimed(alpha, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // explicitly repeating a sent claim never resends
    await store.update(schema.users).set({ email: "changed@example.invalid" }).where(eq(schema.users.id, beta.delivery.userId));
    await sendClaimed(beta, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // changed email cannot receive the old snapshot
    assert.equal(await unsubscribeWithToken(gamma.token.slice(1), store), false);
    assert.equal(await unsubscribeWithToken(gamma.token, store), true);
    assert.equal(await unsubscribeWithToken(gamma.token, store), true);
    await sendClaimed(gamma, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // in-flight unsubscribe is checked before SMTP
    assert.equal((await store.select().from(schema.emailUnsubscribes)
      .where(eq(schema.emailUnsubscribes.email, "gamma@example.invalid"))).length, 1);
    assert.equal(normalizedEmail(emails[0]), normalizedEmail(emails[1]));
    assert.equal(await snapshotAndClaim(due, store, env), null);
    assert.equal(await snapshotAndClaim(due, store, env), null);
    assert.equal(sent.length, 1); // accepted or suppressed claims are never replayed
    assert.deepEqual(new Set((await store.select().from(schema.emailCampaignDeliveries)).map(v => v.status)),
      new Set(["sent", "suppressed"]));

    // A new isolated campaign state exercises crash ambiguity and cancellation.
    await store.insert(schema.users).values({
      id: randomUUID(), email: "delta@example.invalid", username: "real_username_delta",
    });
    await store.delete(schema.emailCampaignDeliveries);
    await store.update(schema.emailCampaigns).set({ status: "scheduled", snapshotAt: null })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const uncertain = await snapshotAndClaim(due, store, env);
    assert.ok(uncertain);
    await store.update(schema.emailCampaignDeliveries).set({ claimedAt: new Date("2026-09-29T07:00:00Z") })
      .where(eq(schema.emailCampaignDeliveries.id, uncertain.delivery.id));
    const deleted = await snapshotAndClaim(due, store, env);
    assert.ok(deleted);
    await store.delete(schema.users).where(eq(schema.users.id, deleted.delivery.userId));
    await sendClaimed(deleted, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // deleted member is never mailed
    const [stale] = await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, uncertain.delivery.id));
    assert.equal(stale.status, "uncertain"); // never claimed again
    assert.equal(await cancelOctoberCampaign(store), "cancelled");
    assert.equal(await cancelOctoberCampaign(store), "cancelled");
    assert.equal((await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.status, "pending"))).length, 0);
    assert.ok((await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.status, "suppressed"))).length >= 2);
    await initializeOctoberCampaign(store, env);
    assert.equal(await snapshotAndClaim(due, store, env), null);
    const [cancelled] = await store.select().from(schema.emailCampaigns);
    assert.equal(cancelled.status, "cancelled"); // seeding never resets cancellation
    assert.equal(sent.length, 1);
    await store.update(schema.emailCampaigns).set({ status: "scheduled", snapshotAt: null })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    assert.equal(await snapshotAndClaim(new Date("2026-09-29T22:00:00Z"), store, env), null);
    const [expired] = await store.select().from(schema.emailCampaigns);
    assert.equal(expired.status, "expired"); // no next-day sends
    assert.equal(await snapshotAndClaim(due, store, env), null);

    // Ambiguous SMTP exceptions must not be retried, even if invoked again.
    await store.delete(schema.emailCampaignDeliveries);
    await store.update(schema.emailCampaigns).set({ status: "scheduled", snapshotAt: null })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const smtpFailure = await snapshotAndClaim(due, store, env);
    assert.ok(smtpFailure);
    let attempted = 0;
    const throwingSender = { sendMail: async (_options: any): Promise<{ accepted: string[] }> => {
      attempted++;
      throw new Error("injected SMTP ambiguity; no network call");
    } };
    await sendClaimed(smtpFailure, throwingSender, store, env, fixed);
    await sendClaimed(smtpFailure, throwingSender, store, env, fixed);
    assert.equal(attempted, 1);
    const [ambiguous] = await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, smtpFailure.delivery.id));
    assert.equal(ambiguous.status, "uncertain");
  } finally {
    await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${name}" CASCADE`);
    await admin.end();
  }
});