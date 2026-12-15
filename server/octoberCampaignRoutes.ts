import { Router, type Express, type Request, type Response, type NextFunction } from "express";
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { isConfiguredPlatformOwner, requirePlatformOwner } from "./globalChallengeLogic";
import { challengePushCampaigns, challengePushDeliveries, emailCampaigns, emailCampaignDeliveries, emailCampaignRetries, emailCampaignRetryRecoveries, emailUnsubscribes, users } from "../shared/schema";
import { OCTOBER_CAMPAIGN, campaignEnabled, hashUnsubscribeToken, recoveryEligible, validUnsubscribeToken } from "./octoberCampaignDefinition";
import { OCTOBER_PUSH, cancelOctoberPushCampaign, pushCampaignEnabled } from "./octoberPushCampaign";
import { queueOctoberRetries, recoverOctoberRetries } from "./octoberCampaignRetry";
import { decemberJoinPushService, prizeReminderService } from "./prizeReminderRuntime";
import { prizeReminderHandler } from "./prizeReminderRoutes";
import { normalizeSmtpCategory } from "../shared/campaignSmtp";

const wrap = (fn: (req: Request, res: Response) => Promise<void>) =>
  (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };

export async function unsubscribeWithToken(token: string, store: typeof db = db) {
  if (!validUnsubscribeToken(token)) return false;
  return store.transaction(async tx => {
    const [delivery] = await tx.select({ email: emailCampaignDeliveries.email }).from(emailCampaignDeliveries)
      .where(eq(emailCampaignDeliveries.tokenHash, hashUnsubscribeToken(token)));
    const [retry] = delivery ? [] : await tx.select({ email: emailCampaignDeliveries.email })
      .from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(eq(emailCampaignRetries.tokenHash, hashUnsubscribeToken(token)));
    const email = delivery?.email ?? retry?.email;
    if (!email) return false;
    await tx.insert(emailUnsubscribes).values({ email }).onConflictDoNothing();
    await tx.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: new Date() })
      .where(and(eq(emailCampaignDeliveries.email, email), eq(emailCampaignDeliveries.status, "pending")));
    await tx.update(emailCampaignRetries).set({ status: "suppressed", finishedAt: new Date(), errorCode: "RECIPIENT_SUPPRESSED" })
      .where(and(eq(emailCampaignRetries.status, "pending"), sql`${emailCampaignRetries.sourceDeliveryId} in
        (select id from email_campaign_deliveries where email = ${email})`));
    return true;
  });
}

export async function cancelOctoberCampaign(store: typeof db = db) {
  return store.transaction(async tx => {
    await tx.insert(emailCampaigns).values({
      id: OCTOBER_CAMPAIGN.id, subject: OCTOBER_CAMPAIGN.subject,
      scheduledAt: OCTOBER_CAMPAIGN.scheduledAt, expiresAt: OCTOBER_CAMPAIGN.expiresAt, status: "cancelled",
    }).onConflictDoNothing();
    const [row] = await tx.select().from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id)).for("update");
    if (row.status === "completed" || row.status === "expired") return row.status;
    await tx.update(emailCampaigns).set({ status: "cancelled" }).where(eq(emailCampaigns.id, row.id));
    await tx.update(emailCampaignDeliveries).set({ status: "suppressed", finishedAt: new Date() })
      .where(and(eq(emailCampaignDeliveries.campaignId, row.id), eq(emailCampaignDeliveries.status, "pending")));
    return "cancelled";
  });
}

export async function octoberCampaignOwner(req: Request, res: Response, next: NextFunction, store: typeof db = db) {
  try {
    if (!req.user?.id) { res.status(401).json({ message: "Authentication required" }); return; }
    const [user] = await store.select({ id: users.id, isPlatformOwner: users.isPlatformOwner })
      .from(users).where(eq(users.id, req.user.id));
    if (!user) { res.status(401).json({ message: "User no longer exists" }); return; }
    requirePlatformOwner(user.isPlatformOwner || isConfiguredPlatformOwner(user.id));
    next();
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 403) {
      res.status(403).json({ message: "Only the platform owner can manage campaigns" }); return;
    }
    next(error);
  }
}

export function registerOctoberCampaignRoutes(app: Express) {
  const router = Router();
  router.get("/unsubscribe/:token", wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = req.params.token;
    if (!validUnsubscribeToken(token)) { res.status(404).send("Invalid unsubscribe link"); return; }
    const [delivery] = await db.select({ id: emailCampaignDeliveries.id }).from(emailCampaignDeliveries)
      .where(eq(emailCampaignDeliveries.tokenHash, hashUnsubscribeToken(token)));
    const [retry] = delivery ? [] : await db.select({ id: emailCampaignRetries.id }).from(emailCampaignRetries)
      .where(eq(emailCampaignRetries.tokenHash, hashUnsubscribeToken(token)));
    if (!delivery && !retry) { res.status(404).send("Invalid unsubscribe link"); return; }
    // Safe for mail scanners: GET never mutates.
    res.type("html").send(`<!doctype html><html><head><meta charset="utf-8"><title>Unsubscribe</title></head><body><h1>Unsubscribe from FayaFlex campaign emails?</h1><form method="post" action="/api/email-campaigns/unsubscribe/${token}"><button type="submit">Confirm unsubscribe</button></form></body></html>`);
  }));
  router.post("/unsubscribe/:token", wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    const token = req.params.token;
    if (!validUnsubscribeToken(token)) { res.status(404).send("Invalid unsubscribe link"); return; }
    const success = await unsubscribeWithToken(token);
    if (!success) { res.status(404).send("Invalid unsubscribe link"); return; }
    res.type("html").send("<!doctype html><html><body><h1>You are unsubscribed from FayaFlex campaign emails.</h1></body></html>");
  }));

  router.get("/october-announcement", isAuthenticated, octoberCampaignOwner, wrap(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    const enabled = campaignEnabled();
    const [campaign] = enabled ? await db.select().from(emailCampaigns).where(eq(emailCampaigns.id, OCTOBER_CAMPAIGN.id)) : [];
    const counts: Record<"pending" | "sending" | "sent" | "failed" | "uncertain" | "suppressed", number> =
      { pending: 0, sending: 0, sent: 0, failed: 0, uncertain: 0, suppressed: 0 };
    if (campaign) {
      const rows = await db.select({ status: emailCampaignDeliveries.status, count: sql<number>`count(*)::int` })
        .from(emailCampaignDeliveries).where(eq(emailCampaignDeliveries.campaignId, campaign.id)).groupBy(emailCampaignDeliveries.status);
      for (const row of rows) if (row.status in counts) counts[row.status as keyof typeof counts] = row.count;
    }
    const retryCounts: Record<"pending" | "sending" | "sent" | "uncertain" | "suppressed" | "failed" | "blocked", number> =
      { pending: 0, sending: 0, sent: 0, uncertain: 0, suppressed: 0, failed: 0, blocked: 0 };
    const retryRows = await db.select({ status: emailCampaignRetries.status, count: sql<number>`count(*)::int` })
      .from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id)).groupBy(emailCampaignRetries.status);
    for (const row of retryRows) if (row.status in retryCounts) retryCounts[row.status as keyof typeof retryCounts] = row.count;
    const [latestDeliveryError] = await db.select({
      errorCategory: emailCampaignDeliveries.errorCategory, finishedAt: emailCampaignDeliveries.finishedAt,
    }).from(emailCampaignDeliveries).where(and(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id),
      inArray(emailCampaignDeliveries.status, ["failed", "uncertain"])))
      .orderBy(desc(emailCampaignDeliveries.finishedAt), desc(emailCampaignDeliveries.id)).limit(1);
    const retrySelection = {
      status: emailCampaignRetries.status, errorCode: emailCampaignRetries.errorCode,
      smtpResponseCode: emailCampaignRetries.smtpResponseCode, finishedAt: emailCampaignRetries.finishedAt,
      errorCategory: emailCampaignRetries.errorCategory,
    };
    const [latestRetryError] = await db.select(retrySelection)
      .from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(and(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id),
        inArray(emailCampaignRetries.status, ["failed", "uncertain"]), isNotNull(emailCampaignRetries.errorCode)))
      .orderBy(desc(emailCampaignRetries.finishedAt), desc(emailCampaignRetries.id)).limit(1);
    const [latestRetryRow] = await db.select(retrySelection)
      .from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id))
      .orderBy(desc(emailCampaignRetries.requestedAt), desc(emailCampaignRetries.id)).limit(1);
    const latestRetry = latestRetryError ?? latestRetryRow;
    const recoveryRows = await db.select({
      retry: emailCampaignRetries, delivery: emailCampaignDeliveries,
      account: { email: users.email, username: users.username },
      unsubscribe: { email: emailUnsubscribes.email },
    }).from(emailCampaignRetries).innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .leftJoin(users, eq(users.id, emailCampaignDeliveries.userId))
      .leftJoin(emailUnsubscribes, eq(emailUnsubscribes.email, emailCampaignDeliveries.email))
      .where(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id));
    const definitive = (row: typeof recoveryRows[number]) => row.retry.status === "uncertain" &&
      ["SMTP_EMESSAGE", "SMTP_EENVELOPE"].includes(row.retry.errorCode ?? "") &&
      row.retry.smtpResponseCode !== null && row.retry.smtpResponseCode >= 500 && row.retry.smtpResponseCode <= 599;
    const eligibleCount = recoveryRows.filter(recoveryEligible).length;
    const [recoveryCount] = await db.select({ count: sql<number>`count(*)::int` })
      .from(emailCampaignRetryRecoveries).innerJoin(emailCampaignRetries, eq(emailCampaignRetryRecoveries.retryId, emailCampaignRetries.id))
      .innerJoin(emailCampaignDeliveries, eq(emailCampaignRetries.sourceDeliveryId, emailCampaignDeliveries.id))
      .where(eq(emailCampaignDeliveries.campaignId, OCTOBER_CAMPAIGN.id));
    res.json({
      id: OCTOBER_CAMPAIGN.id, subject: campaign?.subject ?? OCTOBER_CAMPAIGN.subject,
      scheduledAt: (campaign?.scheduledAt ?? OCTOBER_CAMPAIGN.scheduledAt).toISOString(),
      expiresAt: (campaign?.expiresAt ?? OCTOBER_CAMPAIGN.expiresAt).toISOString(),
      status: !enabled ? "awaiting_publish" : campaign?.status ?? "unavailable",
      enabled, environment: process.env.NODE_ENV ?? "unknown", counts, retryCounts,
      latestDeliveryError: latestDeliveryError
        ? { category: normalizeSmtpCategory(latestDeliveryError.errorCategory), finishedAt: latestDeliveryError.finishedAt }
        : null,
      latestRetry: latestRetry ? { ...latestRetry, errorCategory: latestRetry.errorCode
        ? normalizeSmtpCategory(latestRetry.errorCategory) : null } : null,
      recovery: { eligibleCount, historyCount: recoveryCount?.count ?? 0,
         inFlight: counts.sending > 0 || recoveryRows.some(row => row.retry.status === "sending"),
         ambiguous: recoveryRows.some(row => row.retry.status === "uncertain" && !definitive(row)) },
      lastError: campaign?.lastError ?? (enabled && !campaign ? "CAMPAIGN_NOT_INITIALIZED" : null),
    });
  }));
  router.post("/october-announcement/retry-uncertain", isAuthenticated, octoberCampaignOwner, wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.body?.confirmation !== "I ACCEPT THE DUPLICATE EMAIL RISK") {
      res.status(400).json({ message: "Explicit duplicate-risk confirmation required" }); return;
    }
    try {
      const queued = await queueOctoberRetries(req.user!.id);
      res.json({ queued });
    } catch (error) {
      if (error instanceof Error && ["RETRY_NOT_ENABLED", "CAMPAIGN_WINDOW_EXPIRED", "CAMPAIGN_STOPPED", "CAMPAIGN_NOT_FOUND", "RETRY_BATCH_STOPPED"].includes(error.message)) {
        res.status(409).json({ message: error.message }); return;
      }
      throw error;
    }
  }));
  router.post("/october-announcement/recover-retry-batch", isAuthenticated, octoberCampaignOwner, wrap(async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (req.body?.confirmation !== "I AUTHORIZE THE BLOCKED OCTOBER RETRY RECOVERY") {
      res.status(400).json({ message: "Explicit recovery confirmation required" }); return;
    }
    try {
      res.json(await recoverOctoberRetries(req.user!.id));
    } catch (error) {
      if (error instanceof Error && ["RETRY_NOT_ENABLED", "CAMPAIGN_WINDOW_EXPIRED", "CAMPAIGN_STOPPED",
        "CAMPAIGN_NOT_FOUND", "RETRY_IN_FLIGHT", "RETRY_AMBIGUOUS_OUTCOME"].includes(error.message)) {
        res.status(409).json({ message: error.message }); return;
      }
      throw error;
    }
  }));
  router.post("/october-announcement/cancel", isAuthenticated, octoberCampaignOwner, wrap(async (_req, res) => {
    if (!campaignEnabled()) { res.status(409).json({ message: "Campaign is not enabled in this environment" }); return; }
    const status = await cancelOctoberCampaign();
    res.json({ id: OCTOBER_CAMPAIGN.id, status });
  }));
  app.use("/api/email-campaigns", router);

  const pushRouter = Router();
  pushRouter.get("/prize-reminder", isAuthenticated, octoberCampaignOwner, prizeReminderHandler(prizeReminderService));
  pushRouter.post("/prize-reminder/send", isAuthenticated, octoberCampaignOwner, prizeReminderHandler(prizeReminderService, true));
  pushRouter.get("/december-join", isAuthenticated, octoberCampaignOwner, prizeReminderHandler(decemberJoinPushService));
  pushRouter.post("/december-join/send", isAuthenticated, octoberCampaignOwner, prizeReminderHandler(decemberJoinPushService, true));
  pushRouter.get("/october-announcement", isAuthenticated, octoberCampaignOwner, wrap(async (_req, res) => {
    res.set("Cache-Control", "no-store");
    const enabled = pushCampaignEnabled();
    const [campaign] = enabled ? await db.select().from(challengePushCampaigns).where(eq(challengePushCampaigns.id, OCTOBER_PUSH.id)) : [];
    const counts: Record<"pending" | "sending" | "attempting" | "sent" | "uncertain" | "suppressed", number> =
      { pending: 0, sending: 0, attempting: 0, sent: 0, uncertain: 0, suppressed: 0 };
    if (campaign) {
      const rows = await db.select({ status: challengePushDeliveries.status, count: sql<number>`count(*)::int` })
        .from(challengePushDeliveries).where(eq(challengePushDeliveries.campaignId, campaign.id))
        .groupBy(challengePushDeliveries.status);
      for (const row of rows) if (row.status in counts) counts[row.status as keyof typeof counts] = row.count;
    }
    res.json({
      id: OCTOBER_PUSH.id, title: OCTOBER_PUSH.title, scheduledAt: OCTOBER_PUSH.scheduledAt.toISOString(),
      expiresAt: OCTOBER_PUSH.expiresAt.toISOString(),
      status: !enabled ? "awaiting_publish" : campaign?.status ?? "unavailable",
      enabled, environment: process.env.NODE_ENV ?? "unknown", counts,
      lastError: campaign?.lastError ?? (enabled && !campaign ? "CAMPAIGN_NOT_INITIALIZED" : null),
    });
  }));
  pushRouter.post("/october-announcement/cancel", isAuthenticated, octoberCampaignOwner, wrap(async (_req, res) => {
    if (!pushCampaignEnabled()) { res.status(409).json({ message: "Campaign is not enabled in this environment" }); return; }
    res.json({ id: OCTOBER_PUSH.id, status: await cancelOctoberPushCampaign() });
  }));
  app.use("/api/push-campaigns", pushRouter);
}
