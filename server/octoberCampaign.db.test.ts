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
       CREATE TABLE "${name}".email_campaign_retries (
         id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
         source_delivery_id varchar NOT NULL UNIQUE REFERENCES "${name}".email_campaign_deliveries(id),
         actor_id varchar NOT NULL, status varchar(20) NOT NULL DEFAULT 'pending',
         token_hash varchar(64) UNIQUE, requested_at timestamptz NOT NULL DEFAULT now(),
         claimed_at timestamptz, finished_at timestamptz,
         error_code varchar(64), error_category varchar(32),
          error_code varchar(64), smtp_response_code integer, error_category varchar(32)
       );
       CREATE TABLE "${name}".email_campaign_retry_recoveries (
         id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
         retry_id varchar NOT NULL REFERENCES "${name}".email_campaign_retries(id),
         actor_id varchar NOT NULL, recovered_at timestamptz NOT NULL,
         prior_status varchar(20) NOT NULL, prior_error_code varchar(64),
          prior_smtp_response_code integer, prior_error_category varchar(32), prior_requested_at timestamptz NOT NULL,
         prior_claimed_at timestamptz, prior_finished_at timestamptz
       );
    `);
    // db.ts constructs the default (unused) app pool at import time.
    process.env.DATABASE_URL ??= url;
    const { initializeOctoberCampaign, snapshotAndClaim, sendClaimed } = await import("./octoberCampaignWorker");
    const { cancelOctoberCampaign, unsubscribeWithToken, octoberCampaignOwner } = await import("./octoberCampaignRoutes");
    const ids = Array.from({ length: 5 }, () => randomUUID());
    const emails = [" Alpha@Members.org ", "alpha@members.org", "beta@members.org",
      "suppressed@members.org", "gamma@members.org"];
    for (let i = 0; i < ids.length; i++) {
      await store.insert(schema.users).values({ id: ids[i], username: `real_username_${i}`, email: emails[i] });
    }
    const { isAuthenticated } = await import("./auth");
    const authStatuses: number[] = [];
    const authResponse = {
      status(code: number) { authStatuses.push(code); return this; },
      json(_body: unknown) { return this; },
    };
    let authorized = 0;
    const next = () => { authorized++; };
    await isAuthenticated({ isAuthenticated: () => false, headers: {} } as any, authResponse as any, next);
    await octoberCampaignOwner({} as any, authResponse as any, next, store);
    await octoberCampaignOwner({ user: { id: ids[0] } } as any, authResponse as any, next, store);
    await store.update(schema.users).set({ isPlatformOwner: true }).where(eq(schema.users.id, ids[1]));
    await octoberCampaignOwner({ user: { id: ids[1] } } as any, authResponse as any, next, store);
    assert.deepEqual(authStatuses, [401, 401, 403]);
    assert.equal(authorized, 1);
    await store.insert(schema.emailUnsubscribes).values({ email: "suppressed@members.org" });
    await store.insert(schema.users).values([
      { id: randomUUID(), username: "QA TeSt account", email: "person@members.org" },
      { id: randomUUID(), username: "relay_member", email: "relay@PrivateRelay.AppleID.Com" },
      { id: randomUUID(), username: "reserved_member", email: "person@sub.example" },
      { id: randomUUID(), username: "malformed_member", email: "bad..dots@members.org" },
      { id: randomUUID(), username: "email_member", email: "conTESTant@members.org" },
      { id: randomUUID(), username: "long_local_member", email: `${"a".repeat(65)}@members.org` },
    ]);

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
      new Set(["alpha@members.org", "beta@members.org", "gamma@members.org"]));
    assert.ok(snap.every(row => row.username.startsWith("real_username_")));
    // Existing snapshots must be blocked as well, even when inserted before
    // these rules existed or when the account is edited after the snapshot.
    const excludedUser = { id: randomUUID(), username: "legacy_member", email: "legacy@privaterelay.appleid.com" };
    await store.insert(schema.users).values(excludedUser);
    const [excludedDelivery] = await store.insert(schema.emailCampaignDeliveries).values({
      campaignId: OCTOBER_CAMPAIGN.id, userId: excludedUser.id,
      email: excludedUser.email, username: excludedUser.username,
    }).returning();
    assert.equal(await snapshotAndClaim(due, store, env), null); // other claims are already sending
    assert.equal((await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, excludedDelivery.id)))[0].status, "suppressed");
    const sent: string[] = [];
    const fakeSender = { sendMail: async (options: { to?: string | { address: string } }) => {
      const recipient = typeof options.to === "string" ? options.to : options.to?.address ?? "";
      sent.push(recipient);
      return { accepted: [recipient] };
    } };
    const alpha = claims.find(c => c.delivery.email === "alpha@members.org")!;
    const beta = claims.find(c => c.delivery.email === "beta@members.org")!;
    const gamma = claims.find(c => c.delivery.email === "gamma@members.org")!;
    await sendClaimed(alpha, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1);
    await sendClaimed(alpha, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // explicitly repeating a sent claim never resends
    await store.update(schema.users).set({ email: "changed@members.org" }).where(eq(schema.users.id, beta.delivery.userId));
    await sendClaimed(beta, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // changed email cannot receive the old snapshot
    assert.equal(await unsubscribeWithToken(gamma.token.slice(1), store), false);
    assert.equal(await unsubscribeWithToken(gamma.token, store), true);
    assert.equal(await unsubscribeWithToken(gamma.token, store), true);
    await sendClaimed(gamma, fakeSender, store, env, fixed);
    assert.equal(sent.length, 1); // in-flight unsubscribe is checked before SMTP
    assert.equal((await store.select().from(schema.emailUnsubscribes)
      .where(eq(schema.emailUnsubscribes.email, "gamma@members.org"))).length, 1);
    assert.equal(normalizedEmail(emails[0]), normalizedEmail(emails[1]));
    assert.equal(await snapshotAndClaim(due, store, env), null);
    assert.equal(await snapshotAndClaim(due, store, env), null);
    assert.equal(sent.length, 1); // accepted or suppressed claims are never replayed
    assert.deepEqual(new Set((await store.select().from(schema.emailCampaignDeliveries)).map(v => v.status)),
      new Set(["sent", "suppressed"]));

    // A new isolated campaign state exercises crash ambiguity and cancellation.
    await store.insert(schema.users).values({
      id: randomUUID(), email: "delta@members.org", username: "real_username_delta",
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
       throw { code: "SECRET_PRIVATE_TOKEN", responseCode: 421,
         response: "private@example.invalid outgoing sending blocked" };
    } };
    await sendClaimed(smtpFailure, throwingSender, store, env, fixed);
    await sendClaimed(smtpFailure, throwingSender, store, env, fixed);
    assert.equal(attempted, 1);
    const [ambiguous] = await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, smtpFailure.delivery.id));
    assert.equal(ambiguous.status, "uncertain");
    assert.equal(ambiguous.errorCode, "SMTP_FAILURE");
    assert.equal(ambiguous.errorCategory, "sending_blocked");
    assert.ok(!JSON.stringify(ambiguous).includes("private@example.invalid"));
    assert.ok(!JSON.stringify(ambiguous).includes("SECRET_PRIVATE_TOKEN"));
    const { queueOctoberRetries, claimOctoberRetry, sendOctoberRetry, recoverOctoberRetries } = await import("./octoberCampaignRetry");
    await store.update(schema.emailCampaigns).set({ status: "completed" })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const retryUsers = Array.from({ length: 5 }, (_, i) => ({
      id: randomUUID(), username: `retry_${i}`, email: `retry_${i}@members.org`,
    }));
    await store.insert(schema.users).values(retryUsers);
    const retryOriginals = await store.insert(schema.emailCampaignDeliveries).values(
      retryUsers.map((u, i) => ({
        campaignId: OCTOBER_CAMPAIGN.id, userId: u.id, email: u.email, username: u.username,
        status: i === 4 ? "sent" : "uncertain",
      })),
    ).returning();
    await store.insert(schema.emailUnsubscribes).values({ email: ambiguous.email }).onConflictDoNothing();
    assert.equal(await queueOctoberRetries("owner-id", store, env, due), 4); // unsubscribed original excluded
    await store.insert(schema.emailCampaignRetries).values({
      sourceDeliveryId: ambiguous.id, actorId: "owner-id", requestedAt: new Date("2026-09-28T08:00:00Z"),
    }); // previously queued, now excluded at claim
    assert.equal(await queueOctoberRetries("owner-id", store, env, due), 0);
    assert.equal((await store.select().from(schema.emailCampaignRetries)).length, 5);
    assert.equal((await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.sourceDeliveryId, retryOriginals[4].id))).length, 0);
    assert.ok((await store.select().from(schema.emailCampaignRetries)).every(r => r.actorId === "owner-id"));
    await store.update(schema.emailCampaignRetries).set({ requestedAt: new Date("2026-09-28T08:00:00Z") })
      .where(eq(schema.emailCampaignRetries.sourceDeliveryId, ambiguous.id));
    await store.insert(schema.emailUnsubscribes).values({ email: ambiguous.email }).onConflictDoNothing();
    assert.equal(await claimOctoberRetry(due, store, env), null); // unsubscribed original suppressed
    const first = await claimOctoberRetry(due, store, env);
    assert.ok(first);
    const retrySent: string[] = [];
    const retrySender = { sendMail: async (options: { to?: string | { address: string } }) => {
      const address = typeof options.to === "string" ? options.to : options.to?.address ?? "";
      retrySent.push(address);
      return { accepted: [address] };
    } };
    await sendOctoberRetry(first, retrySender, store, env, fixed);
    await sendOctoberRetry(first, retrySender, store, env, fixed);
    assert.equal(retrySent.length, 1);
    assert.equal(await unsubscribeWithToken(first.token, store), true);
    assert.equal((await store.select().from(schema.emailUnsubscribes)
      .where(eq(schema.emailUnsubscribes.email, first.delivery.email))).length, 1);
    assert.equal(await claimOctoberRetry(due, store, env), null); // one per minute
    const secondTime = new Date(due.getTime() + 60_000);
    const second = await claimOctoberRetry(secondTime, store, env);
    assert.ok(second);
    await store.update(schema.users).set({ email: "changed_retry@members.org" })
      .where(eq(schema.users.id, second.delivery.userId));
    await sendOctoberRetry(second, retrySender, store, env, () => secondTime);
    assert.equal(retrySent.length, 1);
    const thirdTime = new Date(due.getTime() + 120_000);
    const third = await claimOctoberRetry(thirdTime, store, env);
    assert.ok(third);
    const failingSender = { sendMail: async (_options: any): Promise<{ accepted: string[] }> => {
       throw { code: "ECONNECTION", responseCode: 421, response: "private@example.invalid sending blocked" };
    } };
    await sendOctoberRetry(third, failingSender, store, env, () => thirdTime);
    assert.equal(await claimOctoberRetry(new Date(thirdTime.getTime() + 60_000), store, env), null);
    const attempts = await store.select().from(schema.emailCampaignRetries);
    assert.deepEqual(new Set(attempts.map(r => r.status)), new Set(["suppressed", "sent", "uncertain", "blocked"]));
    assert.equal(attempts.filter(r => r.status === "blocked").length, 1);
    assert.equal(attempts.find(r => r.id === third.retry.id)?.errorCode, "SMTP_ECONNECTION");
    assert.equal(attempts.find(r => r.id === third.retry.id)?.smtpResponseCode, 421);
    assert.equal(attempts.find(r => r.id === third.retry.id)?.errorCategory, "sending_blocked");
    assert.ok(attempts.filter(r => r.status === "blocked").every(r => r.errorCategory === null));
    assert.ok(attempts.every(r => !r.errorCode?.includes("@")));
    await assert.rejects(() => queueOctoberRetries("owner-id", store, env, thirdTime), /RETRY_BATCH_STOPPED/);
    assert.equal((await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, retryOriginals[4].id)))[0].status, "sent");
    // A still-in-flight SMTP attempt prevents another claim even after the rate
    // interval. A stale claim stops the whole batch rather than advancing it.
    await store.delete(schema.emailCampaignRetries);
    await store.delete(schema.emailCampaignDeliveries);
    const fresh = Array.from({ length: 2 }, (_, i) => ({
       id: randomUUID(), email: `stale_${i}@members.org`, username: `stale_${i}`,
    }));
    await store.insert(schema.users).values(fresh);
    await store.insert(schema.emailCampaignDeliveries).values(fresh.map(u => ({
      campaignId: OCTOBER_CAMPAIGN.id, userId: u.id, email: u.email, username: u.username, status: "uncertain",
    })));
    assert.equal(await queueOctoberRetries("owner-id", store, env, due), 2);
    const inFlight = await claimOctoberRetry(due, store, env);
    assert.ok(inFlight);
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 60_000), store, env), null);
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 121_000), store, env), null);
    const staleAttempts = await store.select().from(schema.emailCampaignRetries);
    assert.deepEqual(new Set(staleAttempts.map(r => r.status)), new Set(["uncertain", "blocked"]));
    assert.equal(staleAttempts.find(r => r.id === inFlight.retry.id)?.errorCode, "STALE_SMTP_ATTEMPT");
    await assert.rejects(() => queueOctoberRetries("owner-id", store, env, thirdTime), /RETRY_BATCH_STOPPED/);
    await assert.rejects(() => queueOctoberRetries("owner-id", store, env, new Date("2026-09-29T22:00:00Z")),
      /CAMPAIGN_WINDOW_EXPIRED/);

    // Production-shaped recovery: one definitive 550, 46 never-attempted
    // blocked rows, and one accepted original. No network transport is used.
    await store.delete(schema.emailCampaignRetries);
    await store.delete(schema.emailCampaignDeliveries);
    const batchUsers = Array.from({ length: 48 }, (_, i) => ({
       id: randomUUID(), email: `recovery_${i}@members.org`, username: `recovery_${i}`,
    }));
    await store.insert(schema.users).values(batchUsers);
    const originals = await store.insert(schema.emailCampaignDeliveries).values(batchUsers.map((u, i) => ({
      campaignId: OCTOBER_CAMPAIGN.id, userId: u.id, email: u.email, username: u.username,
      status: i === 47 ? "sent" : "uncertain",
    }))).returning();
    assert.equal(await queueOctoberRetries("owner-id", store, env, due), 47);
    const rows = await store.select().from(schema.emailCampaignRetries);
    const rejected = rows.find(r => r.sourceDeliveryId === originals[0].id)!;
    const priorClaimedAt = new Date(due.getTime() - 60_000);
    await store.update(schema.emailCampaignRetries).set({
      status: "uncertain", claimedAt: priorClaimedAt, finishedAt: due,
       errorCode: "SMTP_EMESSAGE", smtpResponseCode: 550, errorCategory: "recipient_rejected",
    }).where(eq(schema.emailCampaignRetries.id, rejected.id));
    await store.update(schema.emailCampaignRetries).set({
      status: "blocked", finishedAt: due, errorCode: "SMTP_BATCH_STOPPED",
    }).where(eq(schema.emailCampaignRetries.status, "pending"));
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 60_000), store, env), null);
    assert.deepEqual(await recoverOctoberRetries("owner-recovery", store, env, due), { queued: 47, status: "queued" });
    assert.deepEqual(await recoverOctoberRetries("owner-recovery", store, env, due), { queued: 0, status: "nothing_eligible" });
    assert.equal((await store.select().from(schema.emailCampaignRetries)).filter(r => r.status === "pending").length, 47);
    assert.ok((await store.select().from(schema.emailCampaignRetries)).every(r => r.actorId === "owner-id"));
    assert.equal((await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.sourceDeliveryId, originals[47].id))).length, 0);
    const history = await store.select().from(schema.emailCampaignRetryRecoveries);
    assert.equal(history.length, 47);
    assert.ok(history.every(h => h.actorId === "owner-recovery" && h.recoveredAt.getTime() === due.getTime()));
    assert.equal(history.find(h => h.retryId === rejected.id)?.priorStatus, "uncertain");
    assert.equal(history.find(h => h.retryId === rejected.id)?.priorSmtpResponseCode, 550);
    assert.equal(history.find(h => h.retryId === rejected.id)?.priorErrorCategory, "recipient_rejected");
    assert.equal(history.find(h => h.retryId === rejected.id)?.priorClaimedAt?.getTime(), priorClaimedAt.getTime());
    assert.equal(history.filter(h => h.priorStatus === "blocked" && h.priorErrorCode === "SMTP_BATCH_STOPPED").length, 46);
    assert.ok(history.filter(h => h.priorStatus === "blocked").every(h => h.priorErrorCategory === null));
    assert.ok(history.every(h => !h.priorErrorCode?.includes("@")));
    await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, { ...env, NODE_ENV: "test" }, due), /RETRY_NOT_ENABLED/);
    await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, env, new Date("2026-09-29T22:00:00Z")),
      /CAMPAIGN_WINDOW_EXPIRED/);
    const nextClaim = await claimOctoberRetry(due, store, env);
    assert.ok(nextClaim);
    await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, env, due), /RETRY_IN_FLIGHT/);
    const rejectionSender = { sendMail: async (_options: any): Promise<{ accepted: string[] }> => {
      throw { code: "EMESSAGE", responseCode: 550 };
    } };
    await sendOctoberRetry(nextClaim, rejectionSender, store, env, fixed);
    assert.equal((await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.id, nextClaim.retry.id)))[0].errorCategory, "unknown");
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 60_000), store, env), null);
    // A new definitive rejection still stops the batch until a fresh owner
    // confirmation; a genuinely ambiguous result cannot be recovered.
    assert.deepEqual(await recoverOctoberRetries("owner-recovery", store, env, due), { queued: 47, status: "queued" });
    const subsequentClaim = await claimOctoberRetry(new Date(due.getTime() + 60_000), store, env);
    assert.ok(subsequentClaim);
    await sendOctoberRetry(subsequentClaim, failingSender, store, env, () => new Date(due.getTime() + 60_000));
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 120_000), store, env), null);
    await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, env, due), /RETRY_AMBIGUOUS_OUTCOME/);
    assert.equal((await store.select().from(schema.emailCampaignRetryRecoveries)).length, 94);
    const ambiguousRetry = subsequentClaim.retry;
    for (const [code, response] of [["SMTP_EMESSAGE", null], ["STALE_SMTP_ATTEMPT", null], ["SMTP_EMESSAGE", 450]] as const) {
      await store.update(schema.emailCampaignRetries).set({ errorCode: code, smtpResponseCode: response })
        .where(eq(schema.emailCampaignRetries.id, ambiguousRetry.id));
      await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, env, due), /RETRY_AMBIGUOUS_OUTCOME/);
    }
    // Even when recovery is allowed again, an accepted retry and original
    // cannot be reset by a repeat click.
    await store.update(schema.emailCampaignRetries).set({ status: "sent", errorCode: null, smtpResponseCode: null })
      .where(eq(schema.emailCampaignRetries.id, ambiguousRetry.id));
    assert.deepEqual(await recoverOctoberRetries("owner-recovery", store, env, due), { queued: 46, status: "queued" });
    assert.equal((await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.id, ambiguousRetry.id)))[0].status, "sent");
    assert.equal((await store.select().from(schema.emailCampaignRetryRecoveries)).length, 140);
    await store.update(schema.emailCampaigns).set({ status: "cancelled" }).where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    await assert.rejects(() => recoverOctoberRetries("owner-recovery", store, env, due), /CAMPAIGN_STOPPED/);

    // Mixed legacy batch: excluded, never-attempted blocked rows must be
    // audited and suppressed, or their blocked status would stop valid claims.
    await store.delete(schema.emailCampaignRetryRecoveries);
    await store.delete(schema.emailCampaignRetries);
    await store.delete(schema.emailCampaignDeliveries);
    await store.update(schema.emailCampaigns).set({ status: "completed" })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const mixedUsers = [
      { id: randomUUID(), username: "allowed_member", email: "allowed@members.org" },
      { id: randomUUID(), username: "test_member", email: "excluded@members.org" },
    ];
    await store.insert(schema.users).values(mixedUsers);
    const mixedOriginals = await store.insert(schema.emailCampaignDeliveries).values(mixedUsers.map(u => ({
      campaignId: OCTOBER_CAMPAIGN.id, userId: u.id, email: u.email, username: u.username, status: "uncertain" as const,
    }))).returning();
    const mixedRetries = await store.insert(schema.emailCampaignRetries).values(mixedOriginals.map(original => ({
      sourceDeliveryId: original.id, actorId: "owner-id", status: "blocked" as const,
      errorCode: "SMTP_BATCH_STOPPED", finishedAt: due,
    }))).returning();
    assert.equal(await claimOctoberRetry(due, store, env), null);
    assert.deepEqual(await recoverOctoberRetries("owner-recovery", store, env, due), { queued: 1, status: "queued" });
    const [excludedRetry] = await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.id, mixedRetries[1].id));
    assert.equal(excludedRetry.status, "suppressed");
    assert.equal(excludedRetry.errorCode, "RECIPIENT_SUPPRESSED");
    assert.equal((await store.select().from(schema.emailCampaignRetryRecoveries)).length, 2);
    const allowedClaim = await claimOctoberRetry(due, store, env);
    assert.equal(allowedClaim?.delivery.email, mixedUsers[0].email);
    const mixedSent: string[] = [];
    await sendOctoberRetry(allowedClaim!, { sendMail: async options => {
      const address = options.to as string;
      mixedSent.push(address);
      return { accepted: [address] };
    } }, store, env, fixed);
    assert.deepEqual(mixedSent, [mixedUsers[0].email]);
    assert.equal((await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.id, mixedRetries[0].id)))[0].status, "sent");
    // No acceptance is an unknown outcome, not a safe automatic resend.
    await store.delete(schema.emailCampaignRetryRecoveries);
    await store.delete(schema.emailCampaignRetries);
    await store.delete(schema.emailCampaignDeliveries);
    await store.update(schema.emailCampaigns).set({ status: "scheduled", snapshotAt: null })
      .where(eq(schema.emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const emptyAcceptance = await snapshotAndClaim(due, store, env);
    assert.ok(emptyAcceptance);
    const noAcceptance = { sendMail: async () => ({ accepted: [] as string[] }) };
    await sendClaimed(emptyAcceptance, noAcceptance, store, env, fixed);
    const [emptyOriginal] = await store.select().from(schema.emailCampaignDeliveries)
      .where(eq(schema.emailCampaignDeliveries.id, emptyAcceptance.delivery.id));
    assert.equal(emptyOriginal.status, "uncertain");
    assert.equal(emptyOriginal.errorCode, "SMTP_ACCEPTANCE_UNCERTAIN");
    assert.equal(emptyOriginal.errorCategory, "unknown");
    assert.equal(await queueOctoberRetries("owner-id", store, env, due) > 0, true);
    const emptyRetry = await claimOctoberRetry(due, store, env);
    assert.ok(emptyRetry);
    await sendOctoberRetry(emptyRetry, noAcceptance, store, env, fixed);
    const [emptyRetryRow] = await store.select().from(schema.emailCampaignRetries)
      .where(eq(schema.emailCampaignRetries.id, emptyRetry.retry.id));
    assert.equal(emptyRetryRow.status, "uncertain");
    assert.equal(emptyRetryRow.errorCategory, "unknown");
    assert.equal(await claimOctoberRetry(new Date(due.getTime() + 60_000), store, env), null);
  } finally {
    await pool.end();
    if (created) await admin.query(`DROP SCHEMA "${name}" CASCADE`);
    await admin.end();
  }
});
