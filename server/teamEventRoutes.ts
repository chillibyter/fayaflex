import type { Express, Request, Response } from "express";
import { and, desc, eq, lt, or } from "drizzle-orm";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { teamMembers, teams, teamFeedEvents } from "../shared/schema";
import { teamEventPageQuery, teamEventSchema } from "../shared/teamEvents";

export async function readTeamEventPage(userId: string, query: ReturnType<typeof teamEventPageQuery.parse>) {
  return db.transaction(tx => readTeamEventPageInTransaction(tx, userId, query));
}

export async function readTeamEventPageInTransaction(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  userId: string,
  query: ReturnType<typeof teamEventPageQuery.parse>,
) {
    const [membership] = await tx.select({ id: teamMembers.id }).from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(and(eq(teamMembers.userId, userId), eq(teamMembers.teamId, query.teamId), eq(teams.status, "active")));
    if (!membership) return null;
    const cursor = query.before && query.beforeId
      ? or(lt(teamFeedEvents.occurredAt, new Date(query.before)), and(
        eq(teamFeedEvents.occurredAt, new Date(query.before)), lt(teamFeedEvents.id, query.beforeId))) : undefined;
    const rows = await tx.select().from(teamFeedEvents)
      .where(and(eq(teamFeedEvents.teamId, query.teamId), cursor))
      .orderBy(desc(teamFeedEvents.occurredAt), desc(teamFeedEvents.id)).limit(query.limit + 1);
    const page = rows.slice(0, query.limit);
    const last = page.at(-1);
    return {
      events: page.map(row => teamEventSchema.parse({ ...row, occurredAt: row.occurredAt.toISOString() })),
      nextCursor: rows.length > query.limit && last
        ? { before: last.occurredAt.toISOString(), beforeId: last.id } : null,
    };
}

export function teamEventHandler(readPage = readTeamEventPage) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "private, no-store");
    if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
    const query = teamEventPageQuery.safeParse(req.query);
    if (!query.success) return res.status(400).json({ message: "Invalid team or pagination cursor" });
    try {
      const result = await readPage(req.user.id, query.data);
      if (!result) return res.status(403).json({ message: "Current team membership required" });
      return res.json(result);
    } catch {
      return res.status(503).json({ message: "Team events are temporarily unavailable. Please retry." });
    }
  };
}

export function registerTeamEventRoutes(app: Express) {
  app.get("/api/team-events", isAuthenticated, teamEventHandler());
}
