import nodemailer from "nodemailer";
import { and, desc, eq, isNull, like, lt, or, sql } from "drizzle-orm";
import { resolve } from "node:path";
import { db } from "./db";
import { emailCampaigns, emailCampaignDeliveries, emailCampaignRetries, emailUnsubscribes, users } from "../shared/schema";
import { OCTOBER_CAMPAIGN, assertCampaignConfig, campaignEnabled, hashUnsubscribeToken, makeUnsubscribeToken, normalizedEmail, renderOctoberEmail } from "./octoberCampaignDefinition";

const transport = nodemailer.createTransport({
  host: process.env.ZOHO_SMTP_HOST || "smtppro.zoho.com", port: 465, secure: true,
  connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  auth: { user: process.env.ZOHO_EMAIL, pass: process.env.ZOHO_APP_PASSWORD },
});
type Sender = { sendMail: (options: Parameters<typeof transport.sendMail>[0]) => Promise<{ accepted?: Array<string | { address: string }> }> };
type Store = typeof db;
const batchStopped = or(eq(emailCampaignRetries.status, "blocked"), and(eq(emailCampaignRetries.status, "uncertain"),
  or(like(emailCampaignRetries.errorCode, "SMTP_%"), eq(emailCampaignRetries.errorCode, "STALE_SMTP_ATTEMPT"))));

// Only an explicit owner action inserts rows. The unique source constraint is the
// durable guard against double clicks, concurrent owners, and repeated requests.
export async function queueOctoberRetries(actorId: string, store: Store = db, env: NodeJS.ProcessEnv = process.env, now = new Date()) {
  if (!campaignEnabled(env)) throw new Error("RETRY_NOT_ENABLED");
  return store.transaction(async tx => {
    const [campaign] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id)).for("update");
    if (!campaign) throw new Error("CAMPAIGN_NOT_FOUND");
    if (now < campaign.scheduledAt || now > campaign.expiresAt) throw new Error("CAMPAIGN_WINDOW_EXPIRED");
    if (campaign.status === "cancelled" || campaign.status === "expired") throw new Error("CAMPAIGN_STOPPED");
    const [stopped] = await tx.select({ id: emailCampaignRetries.id }).from(emailCampaignRetries)
      .where(batchStopped).limit(1);
    if (stopped) throw new Error("RETRY_BATCH_STOPPED");
    const sources = await tx.select({ id: emailCampaignDeliveries.id }).from(emailCampaignDeliveries)
      .leftJoin(emailCampaignRetries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(and(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id),
        eq(emailCampaignDeliveries.status, "uncertain"), isNull(emailCampaignRetries.id)));
    if (!sources.length) return 0;
    const inserted = await tx.insert(emailCampaignRetries)
      .values(sources.map(source => ({ sourceDeliveryId: source.id, actorId })))
      .onConflictDoNothing().returning({ id: emailCampaignRetries.id });
    return inserted.length;
  });
}

// A campaign-row lock serializes claims across instances. SMTP-in-flight retries
// are NEVER reclaimed, including after a crash.
export async function claimOctoberRetry(now = new Date(), store: Store = db, env: NodeJS.ProcessEnv = process.env) {
  if (!campaignEnabled(env)) return null;
  return store.transaction(async tx => {
    const [campaign] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id)).for("update");
    if (!campaign) return null;
    const stale = await tx.update(emailCampaignRetries).set({ status: "uncertain", finishedAt: now, errorCode: "STALE_SMTP_ATTEMPT" })
      .where(and(eq(emailCampaignRetries.status, "sending"), lt(emailCampaignRetries.claimedAt, new Date(now.getTime() - 120_000))))
      .returning({ id: emailCampaignRetries.id });
    if (stale.length) {
      await tx.update(emailCampaignRetries).set({ status: "blocked", finishedAt: now, errorCode: "STALE_BATCH_STOPPED" })
        .where(eq(emailCampaignRetries.status, "pending"));
    }
    if (now > campaign.expiresAt || campaign.status === "cancelled" || campaign.status === "expired") {
      await tx.update(emailCampaignRetries).set({ status: "failed", finishedAt: now, errorCode: "CAMPAIGN_WINDOW_EXPIRED" })
        .where(eq(emailCampaignRetries.status, "pending"));
      return null;
    }
    const [stopped] = await tx.select({ id: emailCampaignRetries.id }).from(emailCampaignRetries)
      .where(batchStopped).limit(1);
    if (stopped) return null;
    const [inFlight] = await tx.select({ id: emailCampaignRetries.id }).from(emailCampaignRetries)
      .where(eq(emailCampaignRetries.status, "sending")).limit(1);
    if (inFlight) return null;
    const [last] = await tx.select({ claimedAt: emailCampaignRetries.claimedAt }).from(emailCampaignRetries)
      .where(sql`${emailCampaignRetries.claimedAt} is not null`).orderBy(desc(emailCampaignRetries.claimedAt)).limit(1);
    if (last?.claimedAt && now.getTime() - last.claimedAt.getTime() < 60_000) return null;
    const [row] = await tx.select({ retry: emailCampaignRetries, delivery: emailCampaignDeliveries })
      .from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(and(eq(emailCampaignRetries.status, "pending"), eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id),
        eq(emailCampaignDeliveries.status, "uncertain"))).orderBy(emailCampaignRetries.requestedAt, emailCampaignRetries.id).limit(1);
    if (!row) return null;
    const [account] = await tx.select({ email: users.email }).from(users).where(eq(users.id, row.delivery.userId));
    const [unsubscribed] = await tx.select({ email: emailUnsubscribes.email }).from(emailUnsubscribes)
      .where(eq(emailUnsubscribes.email, row.delivery.email));
    if (!account || normalizedEmail(account.email) !== row.delivery.email || unsubscribed) {
      await tx.update(emailCampaignRetries).set({ status: "suppressed", finishedAt: now, errorCode: "RECIPIENT_SUPPRESSED" })
        .where(eq(emailCampaignRetries.id, row.retry.id));
      return null;
    }
    const token = makeUnsubscribeToken();
    const [retry] = await tx.update(emailCampaignRetries)
      .set({ status: "sending", claimedAt: now, tokenHash: hashUnsubscribeToken(token) })
      .where(and(eq(emailCampaignRetries.id, row.retry.id), eq(emailCampaignRetries.status, "pending"))).returning();
    return retry ? { retry, delivery: row.delivery, token } : null;
  });
}

function safeSmtpDiagnostic(error: unknown) {
  const value = error && typeof error === "object" ? error as { code?: unknown; responseCode?: unknown } : {};
  const code = typeof value.code === "string" && /^[A-Z][A-Z0-9_]{0,39}$/.test(value.code)
    ? `SMTP_${value.code}` : "SMTP_FAILURE";
  const responseCode = typeof value.responseCode === "number" && Number.isInteger(value.responseCode) &&
    value.responseCode >= 400 && value.responseCode <= 599 ? value.responseCode : null;
  return { code, responseCode };
}

export async function sendOctoberRetry(
  claim: NonNullable<Awaited<ReturnType<typeof claimOctoberRetry>>>,
  sender: Sender = transport, store: Store = db, env: NodeJS.ProcessEnv = process.env, now: () => Date = () => new Date(),
) {
  const { retry, delivery, token } = claim;
  // Each check is repeated directly before SMTP, after template rendering.
  const eligible = async () => {
    const [campaign] = await store.select({ status: emailCampaigns.status, expiresAt: emailCampaigns.expiresAt, scheduledAt: emailCampaigns.scheduledAt })
      .from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id));
    const [original] = await store.select({ status: emailCampaignDeliveries.status }).from(emailCampaignDeliveries).where(eq(emailCampaignDeliveries.id, delivery.id));
    const [current] = await store.select({ status: emailCampaignRetries.status }).from(emailCampaignRetries).where(eq(emailCampaignRetries.id, retry.id));
    const [account] = await store.select({ email: users.email }).from(users).where(eq(users.id, delivery.userId));
    const [unsubscribed] = await store.select({ email: emailUnsubscribes.email }).from(emailUnsubscribes).where(eq(emailUnsubscribes.email, delivery.email));
    return campaign && now() >= campaign.scheduledAt && now() <= campaign.expiresAt &&
      campaign.status !== "cancelled" && campaign.status !== "expired" &&
      original?.status === "uncertain" && current?.status === "sending" &&
      account && normalizedEmail(account.email) === delivery.email && !unsubscribed && campaignEnabled(env);
  };
  if (!await eligible()) {
    await store.update(emailCampaignRetries).set({ status: "suppressed", finishedAt: now(), errorCode: "ELIGIBILITY_CHANGED" })
      .where(and(eq(emailCampaignRetries.id, retry.id), eq(emailCampaignRetries.status, "sending")));
    return;
  }
  let content: ReturnType<typeof renderOctoberEmail>;
  try {
    assertCampaignConfig(env);
    content = renderOctoberEmail(delivery.username, token);
    await import("node:fs/promises").then(fs => fs.access(resolve(process.cwd(), "client/public/fayaflex-logo.png")));
  } catch {
    await store.update(emailCampaignRetries).set({ status: "failed", finishedAt: now(), errorCode: "PRE_SEND_FAILURE" })
      .where(and(eq(emailCampaignRetries.id, retry.id), eq(emailCampaignRetries.status, "sending")));
    await store.update(emailCampaignRetries).set({ status: "blocked", finishedAt: now(), errorCode: "PRE_SEND_FAILURE" })
      .where(eq(emailCampaignRetries.status, "pending"));
    return;
  }
  if (!await eligible()) {
    await store.update(emailCampaignRetries).set({ status: "suppressed", finishedAt: now(), errorCode: "ELIGIBILITY_CHANGED" })
      .where(and(eq(emailCampaignRetries.id, retry.id), eq(emailCampaignRetries.status, "sending")));
    return;
  }
  try {
    const result = await sender.sendMail({
      from: `"FayaFlex" <${env.ZOHO_EMAIL}>`, to: delivery.email,
      subject: OCTOBER_CAMPAIGN.subject, html: content.html, text: content.text,
      attachments: [{ filename: "fayaflex-logo.png", path: resolve(process.cwd(), "client/public/fayaflex-logo.png"), cid: "fayaflex-logo" }],
      headers: { "List-Unsubscribe": `<${content.url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    const accepted = result.accepted?.some(address => normalizedEmail(typeof address === "string" ? address : address.address) === delivery.email);
    await store.update(emailCampaignRetries).set({
      status: accepted ? "sent" : "uncertain", finishedAt: now(), errorCode: accepted ? null : "SMTP_ACCEPTANCE_UNCERTAIN",
    }).where(and(eq(emailCampaignRetries.id, retry.id), eq(emailCampaignRetries.status, "sending")));
    if (!accepted) await store.update(emailCampaignRetries).set({ status: "blocked", finishedAt: now(), errorCode: "SMTP_ACCEPTANCE_UNCERTAIN" })
      .where(eq(emailCampaignRetries.status, "pending"));
  } catch (error) {
    const diagnostic = safeSmtpDiagnostic(error);
    await store.transaction(async tx => {
      await tx.update(emailCampaignRetries).set({ status: "uncertain", finishedAt: now(), errorCode: diagnostic.code, smtpResponseCode: diagnostic.responseCode })
        .where(and(eq(emailCampaignRetries.id, retry.id), eq(emailCampaignRetries.status, "sending")));
      // Ambiguous result or systemic outage: never burn remaining queue.
      await tx.update(emailCampaignRetries).set({ status: "blocked", finishedAt: now(), errorCode: "SMTP_BATCH_STOPPED" })
        .where(eq(emailCampaignRetries.status, "pending"));
    });
    console.error("[October retry] SMTP attempt uncertain; batch stopped");
  }
}

export async function pollOctoberRetries(
  store: Store = db, env: NodeJS.ProcessEnv = process.env, sender: Sender = transport, now: () => Date = () => new Date(),
) {
  if (!campaignEnabled(env)) return;
  const claim = await claimOctoberRetry(now(), store, env);
  if (claim) await sendOctoberRetry(claim, sender, store, env, now);
}