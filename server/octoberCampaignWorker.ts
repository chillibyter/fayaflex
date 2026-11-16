import nodemailer from "nodemailer";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { emailCampaigns, emailCampaignDeliveries, emailUnsubscribes, users } from "../shared/schema";
import { OCTOBER_CAMPAIGN, CampaignConfigurationError, assertCampaignConfig, campaignEnabled, campaignWindow, eligibleOctoberRecipient, eligibleOctoberRecipientSql, hashUnsubscribeToken, makeUnsubscribeToken, normalizedEmail, renderOctoberEmail } from "./octoberCampaignDefinition";
import { resolve } from "node:path";
import { pollOctoberRetries } from "./octoberCampaignRetry";
import { safeSmtpDiagnostic } from "./campaignSmtpDiagnostic";

type Delivery = typeof emailCampaignDeliveries.$inferSelect;

// The campaign row is the serialization point for initialization, snapshot,
// claims, cancellation, and finalization across application instances.
export async function initializeOctoberCampaign(store: typeof db = db, env: NodeJS.ProcessEnv = process.env) {
  if (!campaignEnabled(env)) return;
  assertCampaignConfig(env);
  await store.insert(emailCampaigns).values({
    id: OCTOBER_CAMPAIGN.id, subject: OCTOBER_CAMPAIGN.subject,
    scheduledAt: OCTOBER_CAMPAIGN.scheduledAt, expiresAt: OCTOBER_CAMPAIGN.expiresAt,
  }).onConflictDoNothing();
  await store.update(emailCampaigns).set({ lastError: null }).where(and(
    eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id),
    inArray(emailCampaigns.lastError, ["CAMPAIGN_CONFIG_INVALID", "CAMPAIGN_POLL_ERROR"]),
  ));
}

export async function snapshotAndClaim(now = new Date(), store: typeof db = db, env: NodeJS.ProcessEnv = process.env): Promise<{ delivery: Delivery; token: string } | null> {
  if (!campaignEnabled(env)) return null;
  return store.transaction(async tx => {
    const [campaign] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id)).for("update");
    if (!campaign) return null;
    // Reconcile across restarts, including after cancellation/expiry. Never
    // return a stale sending row to the queue.
    await tx.update(emailCampaignDeliveries).set({ status: "uncertain", finishedAt: now, errorCode: "STALE_SMTP_ATTEMPT", errorCategory: "unknown" })
      .where(and(eq(emailCampaignDeliveries.campaignId, campaign.id), eq(emailCampaignDeliveries.status, "sending"),
        sql`${emailCampaignDeliveries.claimedAt} < ${new Date(now.getTime() - 120_000)}`));
    if (campaign.status === "cancelled" || campaign.status === "expired" || campaign.status === "completed") return null;
    const window = campaignWindow(now, campaign.scheduledAt, campaign.expiresAt);
    if (window === "expired") {
      await tx.update(emailCampaigns).set({ status: "expired" }).where(eq(emailCampaigns.id, campaign.id));
      await tx.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: now })
        .where(and(eq(emailCampaignDeliveries.campaignId, campaign.id), eq(emailCampaignDeliveries.status, "pending")));
      return null;
    }
    if (window === "waiting") return null;
    if (!campaign.snapshotAt) {
      // Single SQL statement chooses one real account per normalized email at
      // snapshot time. No pagination can silently omit members.
      await tx.execute(sql`
        INSERT INTO email_campaign_deliveries (campaign_id, user_id, email, username)
        SELECT ${campaign.id}, picked.id, picked.email, picked.username
        FROM (
          SELECT DISTINCT ON (lower(btrim(u.email)))
            u.id, lower(btrim(u.email)) AS email, u.username
          FROM users u
          WHERE ${eligibleOctoberRecipientSql(sql`u.email`, sql`u.username`)}
            AND NOT EXISTS (SELECT 1 FROM email_unsubscribes s WHERE s.email = lower(btrim(u.email)))
          ORDER BY lower(btrim(u.email)), u.created_at NULLS LAST, u.id
        ) picked
        ON CONFLICT (campaign_id, email) DO NOTHING
      `);
      await tx.update(emailCampaigns).set({ snapshotAt: now, status: "sending" }).where(eq(emailCampaigns.id, campaign.id));
    }
    // SMTP calls committed as sending are NEVER reclaimed.
    const [candidate] = await tx.select().from(emailCampaignDeliveries)
      .where(and(eq(emailCampaignDeliveries.campaignId, campaign.id), eq(emailCampaignDeliveries.status, "pending")))
      .orderBy(emailCampaignDeliveries.id).limit(1);
    if (!candidate) {
      const [inFlight] = await tx.select({ id: emailCampaignDeliveries.id }).from(emailCampaignDeliveries)
        .where(and(eq(emailCampaignDeliveries.campaignId, campaign.id), eq(emailCampaignDeliveries.status, "sending"))).limit(1);
      if (!inFlight) await tx.update(emailCampaigns).set({ status: "completed" }).where(eq(emailCampaigns.id, campaign.id));
      return null;
    }
    // Recheck account/email and suppressions immediately before claiming.
    const [account] = await tx.select({ email: users.email, username: users.username }).from(users).where(eq(users.id, candidate.userId));
    const [suppressed] = await tx.select({ email: emailUnsubscribes.email }).from(emailUnsubscribes).where(eq(emailUnsubscribes.email, candidate.email));
    if (!account || normalizedEmail(account.email) !== candidate.email || suppressed ||
        !eligibleOctoberRecipient(candidate.email, candidate.username) ||
        !eligibleOctoberRecipient(account.email, account.username)) {
      await tx.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: now }).where(eq(emailCampaignDeliveries.id, candidate.id));
      return null;
    }
    const token = makeUnsubscribeToken();
    const [delivery] = await tx.update(emailCampaignDeliveries)
      .set({ status: "sending", claimedAt: now, tokenHash: hashUnsubscribeToken(token) })
      .where(and(eq(emailCampaignDeliveries.id, candidate.id), eq(emailCampaignDeliveries.status, "pending"))).returning();
    return delivery ? { delivery, token } : null;
  });
}

const transport = nodemailer.createTransport({
  host: process.env.ZOHO_SMTP_HOST || "smtppro.zoho.com", port: 465, secure: true,
  connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  auth: { user: process.env.ZOHO_EMAIL, pass: process.env.ZOHO_APP_PASSWORD },
});

type CampaignSender = {
  sendMail: (options: Parameters<typeof transport.sendMail>[0]) => Promise<{ accepted?: Array<string | { address: string }> }>;
};

export async function sendClaimed(
  claim: { delivery: Delivery; token: string },
  sender: CampaignSender = transport,
  store: typeof db = db,
  env: NodeJS.ProcessEnv = process.env,
  now: () => Date = () => new Date(),
) {
  const { delivery, token } = claim;
  // Avoid sending after a cancellation, expiry, email edit, deletion or
  // unsubscribe that happened since the claim was committed.
  const [campaign] = await store.select({ status: emailCampaigns.status, expiresAt: emailCampaigns.expiresAt })
    .from(emailCampaigns).where(eq(emailCampaigns.id, delivery.campaignId));
  const [account] = await store.select({ email: users.email, username: users.username }).from(users).where(eq(users.id, delivery.userId));
  const [suppressed] = await store.select({ email: emailUnsubscribes.email }).from(emailUnsubscribes).where(eq(emailUnsubscribes.email, delivery.email));
  if (!campaign || campaign.status === "cancelled" || now() > campaign.expiresAt ||
      !account || normalizedEmail(account.email) !== delivery.email || suppressed || !campaignEnabled(env) ||
      !eligibleOctoberRecipient(delivery.email, delivery.username) ||
      !eligibleOctoberRecipient(account.email, account.username)) {
    await store.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: now() })
      .where(and(eq(emailCampaignDeliveries.id, delivery.id), eq(emailCampaignDeliveries.status, "sending")));
    return;
  }
  let content: ReturnType<typeof renderOctoberEmail>;
  try {
    assertCampaignConfig(env);
    content = renderOctoberEmail(delivery.username, token);
    // Catch missing inline icon locally, before an SMTP attempt can start.
    await import("node:fs/promises").then(fs => fs.access(resolve(process.cwd(), "client/public/fayaflex-logo.png")));
  } catch {
    await store.update(emailCampaignDeliveries).set({ status: "failed", finishedAt: now(), errorCode: "CAMPAIGN_PRE_SEND_FAILURE", errorCategory: "unknown" })
      .where(and(eq(emailCampaignDeliveries.id, delivery.id), eq(emailCampaignDeliveries.status, "sending")));
    await recordCampaignError("CAMPAIGN_PRE_SEND_FAILURE", store);
    return;
  }
  // Rendering and file access can cross the expiry boundary; recheck before
  // initiating SMTP, including changes made during rendering.
  const [latestCampaign] = await store.select({ status: emailCampaigns.status, expiresAt: emailCampaigns.expiresAt })
    .from(emailCampaigns).where(eq(emailCampaigns.id, delivery.campaignId));
  const [latestAccount] = await store.select({ email: users.email, username: users.username }).from(users).where(eq(users.id, delivery.userId));
  const [latestSuppression] = await store.select({ email: emailUnsubscribes.email })
    .from(emailUnsubscribes).where(eq(emailUnsubscribes.email, delivery.email));
  const [latestDelivery] = await store.select({ status: emailCampaignDeliveries.status })
    .from(emailCampaignDeliveries).where(eq(emailCampaignDeliveries.id, delivery.id));
  if (!latestCampaign || latestCampaign.status !== "sending" || now() > latestCampaign.expiresAt ||
      !latestAccount || normalizedEmail(latestAccount.email) !== delivery.email || latestSuppression ||
      latestDelivery?.status !== "sending" || !campaignEnabled(env) ||
      !eligibleOctoberRecipient(delivery.email, delivery.username) ||
      !eligibleOctoberRecipient(latestAccount.email, latestAccount.username)) {
    await store.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: now() })
      .where(and(eq(emailCampaignDeliveries.id, delivery.id), eq(emailCampaignDeliveries.status, "sending")));
    return;
  }
  try {
    const result = await sender.sendMail({
      from: `"FayaFlex" <${env.ZOHO_EMAIL}>`, to: delivery.email,
      subject: OCTOBER_CAMPAIGN.subject, html: content.html, text: content.text,
      attachments: [{ filename: "fayaflex-logo.png", path: resolve(process.cwd(), "client/public/fayaflex-logo.png"), cid: "fayaflex-logo" }],
      headers: { "List-Unsubscribe": `<${content.url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    // Partial/empty SMTP acceptance is ambiguous, never retry automatically.
    const accepted = result.accepted?.some(address => normalizedEmail(typeof address === "string" ? address : address.address) === delivery.email);
    await store.update(emailCampaignDeliveries).set({
      status: accepted ? "sent" : "uncertain", finishedAt: now(),
      errorCode: accepted ? null : "SMTP_ACCEPTANCE_UNCERTAIN", errorCategory: accepted ? null : "unknown",
    })
      .where(and(eq(emailCampaignDeliveries.id, delivery.id), eq(emailCampaignDeliveries.status, "sending")));
  } catch (error) {
    const diagnostic = safeSmtpDiagnostic(error);
    await store.update(emailCampaignDeliveries).set({
      status: "uncertain", finishedAt: now(), errorCode: diagnostic.code, errorCategory: diagnostic.category,
    })
      .where(and(eq(emailCampaignDeliveries.id, delivery.id), eq(emailCampaignDeliveries.status, "sending")));
    console.error("[October campaign] SMTP result uncertain; delivery will not retry");
  }
}

async function recordCampaignError(code: string, store: typeof db = db) {
  try {
    await store.insert(emailCampaigns).values({
      id: OCTOBER_CAMPAIGN.id, subject: OCTOBER_CAMPAIGN.subject,
      scheduledAt: OCTOBER_CAMPAIGN.scheduledAt, expiresAt: OCTOBER_CAMPAIGN.expiresAt,
      lastError: code,
    }).onConflictDoNothing();
    await store.update(emailCampaigns).set({ lastError: code }).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id));
  } catch {
    console.error("[October campaign] Could not persist safe error code (database unavailable)");
  }
}

let running = false;
export async function pollOctoberCampaign() {
  if (!campaignEnabled() || running) return;
  running = true;
  try {
    await initializeOctoberCampaign();
    for (let i = 0; i < 5; i++) {
      const claim = await snapshotAndClaim();
      if (!claim) break;
      await sendClaimed(claim);
      if (i < 4) await new Promise(resolve => setTimeout(resolve, 1000));
    }
  } catch (error) {
    const code = error instanceof CampaignConfigurationError ? "CAMPAIGN_CONFIG_INVALID" : "CAMPAIGN_POLL_ERROR";
    await recordCampaignError(code);
    console.error(`[October campaign] ${code} (no recipients logged)`);
  } finally {
    running = false;
  }
}

export function startOctoberCampaignScheduler() {
  if (!campaignEnabled()) return;
  // Do not hold up HTTP startup; failures are reported and retried at next poll.
  const tick = async () => {
    await pollOctoberCampaign();
    try { await pollOctoberRetries(); }
    catch { console.error("[October retry] RETRY_POLL_ERROR (no recipients logged)"); }
  };
  void tick();
  const timer = setInterval(() => void tick(), 60_000);
  timer.unref();
}
