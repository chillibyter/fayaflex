import { inviteReportQuery } from "./inviteOutcomes";
import type { Express } from "express";
import { eq } from "drizzle-orm";
import { users } from "../shared/schema";
import { storeDownloadRoute } from "./storeDownloadRoute";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { isConfiguredPlatformOwner } from "./globalChallengeLogic";
import { activationProgressQuery, growthLimitations, growthReviewQuery } from "./growthReview";
import { activationReportHandler } from "./activationReport";
import { buildFunnelReport, funnelDatabaseQuery, funnelHandler, loadSyncCounts } from "./funnelReport";

export function registerGrowthReviewRoutes(app: Express) {
  const isOwner = async (userId: string) => {
    const [actor] = await db.select({ owner: users.isPlatformOwner }).from(users).where(eq(users.id, userId));
    return !!actor && (actor.owner === true || isConfiguredPlatformOwner(userId));
  };
  app.get("/api/admin/invite-outcomes", isAuthenticated, async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    try {
      if (!req.user?.id || !await isOwner(req.user.id)) return res.sendStatus(403);
      const { rows } = await db.execute(inviteReportQuery(new Date()));
      return res.json(rows.map(({ week, status, accepted, replied }) => status === "unavailable"
        ? { week, status } : { week, status, accepted, replied }));
    } catch { return res.sendStatus(503); }
  });
  app.post("/api/admin/store-downloads", isAuthenticated, storeDownloadRoute(db, isOwner));
  app.get("/api/admin/funnel", isAuthenticated, funnelHandler(isOwner, async () => {
    const asOf = new Date();
    const [database, analytics] = await Promise.allSettled([
      db.execute(funnelDatabaseQuery(process.env.FAYAFLEX_OWNER_USER_ID?.trim() || "", asOf)),
      loadSyncCounts(asOf),
    ]);
    return buildFunnelReport(asOf, database.status === "fulfilled" ? database.value.rows : null,
      analytics.status === "fulfilled" ? analytics.value : null);
  }));
  app.get("/api/admin/activation", isAuthenticated, activationReportHandler(async userId => {
    const [actor] = await db.select({ owner: users.isPlatformOwner }).from(users).where(eq(users.id, userId));
    return !!actor && (actor.owner === true || isConfiguredPlatformOwner(userId));
  }));
  app.get("/api/activation/progress", isAuthenticated, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
    try {
      const result = await db.execute(activationProgressQuery(req.user.id));
      res.json(result.rows[0]);
    } catch {
      res.status(503).json({ message: "Activity progress is temporarily unavailable." });
    }
  });
  app.get("/api/growth/overview", isAuthenticated, async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
    try {
      const [actor] = await db.select({ owner: users.isPlatformOwner }).from(users).where(eq(users.id, req.user.id));
      if (!actor || !(actor.owner === true || isConfiguredPlatformOwner(req.user.id))) {
        return res.status(403).json({ message: "Only the platform owner can view the growth review." });
      }
      const result = await db.execute(growthReviewQuery(process.env.FAYAFLEX_OWNER_USER_ID?.trim() || "", new Date()));
      res.json({ ...(result.rows[0].report as object), limitations: growthLimitations });
    } catch {
      res.status(503).json({ message: "Growth review is temporarily unavailable. No metrics have been estimated." });
    }
  });
}
