import type { Express, Request, Response } from "express";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { storage } from "./storage";
import { feedPosts, teamFeedEvents, teamFeedReactions, teamMembers, teams, users } from "../shared/schema";
import { visibleFeedPosts } from "./feedVisibility";
import { feedPostSchema, reactionSummarySchema, reactionValue, teamEventSchema, teamFeedPageSchema,
  type TeamFeedItem } from "../shared/teamEvents";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type TargetType = "post" | "event";
export const feedQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(12),
  before: z.string().datetime().optional(),
  beforeKey: z.string().regex(/^(post|event):.{1,100}$/).optional(),
  /** Only this member's own posts (no team events or announcements). */
  author: z.string().min(1).max(100).optional(),
}).refine(q => Boolean(q.before) === Boolean(q.beforeKey), { message: "Incomplete cursor" });
const reactionBody = z.object({ reaction: reactionValue.nullable() }).strict();
const targetParams = z.object({ type: z.enum(["post", "event"]), id: z.string().min(1).max(100) });

export async function visiblePostAuthors(tx: Tx, userId: string) {
  const rows = await tx.execute(sql`
    SELECT DISTINCT peer.user_id FROM team_members own
    JOIN team_members peer ON peer.team_id = own.team_id WHERE own.user_id = ${userId}
  `);
  return Array.from(new Set([userId, ...rows.rows.map(row => row.user_id as string)]));
}

export async function authorizeReaction(tx: Tx, viewer: string, type: TargetType, id: string) {
  if (type === "post") {
    const authors = await visiblePostAuthors(tx, viewer);
    const [post] = await tx.select({ id: feedPosts.id }).from(feedPosts)
      .where(and(eq(feedPosts.id, id), visibleFeedPosts(authors)));
    return Boolean(post);
  }
  const [event] = await tx.select({ id: teamFeedEvents.id }).from(teamFeedEvents)
    .innerJoin(teamMembers, eq(teamMembers.teamId, teamFeedEvents.teamId))
    .innerJoin(teams, eq(teams.id, teamFeedEvents.teamId))
    .where(and(eq(teamFeedEvents.id, id), eq(teamMembers.userId, viewer), eq(teams.status, "active")));
  return Boolean(event);
}

export async function reactionSummaries(tx: Tx, userId: string, postIds: string[], eventIds: string[]) {
  const result = new Map<string, z.infer<typeof reactionSummarySchema>>();
  for (const id of postIds) result.set(`post:${id}`, { counts: { strong: 0, fire: 0, clap: 0 }, selection: null });
  for (const id of eventIds) result.set(`event:${id}`, { counts: { strong: 0, fire: 0, clap: 0 }, selection: null });
  if (!result.size) return result;
  const rows = await tx.select({
    postId: teamFeedReactions.postId, eventId: teamFeedReactions.eventId,
    reaction: teamFeedReactions.reaction,
    count: sql<number>`count(*)::int`,
    mine: sql<boolean>`bool_or(${teamFeedReactions.userId} = ${userId})`,
  }).from(teamFeedReactions).where(or(
    postIds.length ? inArray(teamFeedReactions.postId, postIds) : undefined,
    eventIds.length ? inArray(teamFeedReactions.eventId, eventIds) : undefined,
  )).groupBy(teamFeedReactions.postId, teamFeedReactions.eventId, teamFeedReactions.reaction);
  for (const row of rows) {
    const value = reactionValue.parse(row.reaction);
    const summary = result.get(row.postId ? `post:${row.postId}` : `event:${row.eventId}`)!;
    summary.counts[value] = row.count;
    if (row.mine) summary.selection = value;
  }
  return result;
}

export async function saveReaction(tx: Tx, userId: string, type: TargetType, id: string,
  reaction: z.infer<typeof reactionValue> | null) {
  if (!await authorizeReaction(tx, userId, type, id)) return null;
  const target = type === "post" ? teamFeedReactions.postId : teamFeedReactions.eventId;
  // The write itself determines whether anything changed, including concurrent retries.
  let changed: boolean;
  if (reaction === null) {
    const removed = await tx.delete(teamFeedReactions).where(and(eq(target, id), eq(teamFeedReactions.userId, userId)))
      .returning({ reaction: teamFeedReactions.reaction });
    changed = removed.length > 0;
  } else {
    const saved = await tx.insert(teamFeedReactions).values({
      userId, postId: type === "post" ? id : null, eventId: type === "event" ? id : null, reaction,
    }).onConflictDoUpdate({ target: [target, teamFeedReactions.userId], set: { reaction },
      setWhere: sql`${teamFeedReactions.reaction} IS DISTINCT FROM ${reaction}`,
    }).returning({ reaction: teamFeedReactions.reaction });
    changed = saved.length > 0;
  }
  const summaries = await reactionSummaries(tx, userId, type === "post" ? [id] : [], type === "event" ? [id] : []);
  return { ...reactionSummarySchema.parse(summaries.get(`${type}:${id}`)), changed };
}

/** Stable keyset pagination over BOTH streams before applying the page limit. */
/** Thrown when a viewer asks for posts by someone they share no team with. */
export class FeedAuthorNotVisible extends Error {}

export async function readFeedKeys(tx: Tx, viewer: string, query: z.infer<typeof feedQuery>) {
  const authors = await visiblePostAuthors(tx, viewer);
  const cursor = query.before && query.beforeKey
    ? sql`WHERE (occurred_at, sort_key) < (${new Date(query.before)}::timestamp, ${query.beforeKey})`
    : sql``;
  if (query.author) {
    // A personal feed: only the author's own posts, and only for the author
    // themself or someone who currently shares a team with them.
    if (!authors.includes(query.author)) throw new FeedAuthorNotVisible();
    const rows = await tx.execute(sql`
      WITH combined AS (
        SELECT 'post' AS type, ${feedPosts.id} AS id, date_trunc('milliseconds', ${feedPosts.createdAt}) AS occurred_at,
          'post:' || ${feedPosts.id} AS sort_key FROM ${feedPosts} WHERE ${feedPosts.userId} = ${query.author}
      )
      SELECT type, id, occurred_at, sort_key FROM combined ${cursor}
      ORDER BY occurred_at DESC, sort_key DESC LIMIT ${query.limit + 1}
    `);
    return rows.rows as unknown as { type: TargetType; id: string; occurred_at: Date; sort_key: string }[];
  }
  const rows = await tx.execute(sql`
    WITH combined AS (
      SELECT 'post' AS type, ${feedPosts.id} AS id, date_trunc('milliseconds', ${feedPosts.createdAt}) AS occurred_at,
        'post:' || ${feedPosts.id} AS sort_key FROM ${feedPosts} WHERE ${visibleFeedPosts(authors)}
      UNION ALL
      SELECT 'event', e.id, date_trunc('milliseconds', e.occurred_at), 'event:' || e.id FROM team_feed_events e
      JOIN teams t ON t.id = e.team_id
      WHERE t.status = 'active' AND EXISTS (
        SELECT 1 FROM team_members m WHERE m.team_id = e.team_id AND m.user_id = ${viewer})
    )
    SELECT type, id, occurred_at, sort_key FROM combined ${cursor}
    ORDER BY occurred_at DESC, sort_key DESC LIMIT ${query.limit + 1}
  `);
  return rows.rows as unknown as { type: TargetType; id: string; occurred_at: Date; sort_key: string }[];
}

export async function readTeamFeed(viewer: string, query: z.infer<typeof feedQuery>) {
  const data = await db.transaction(async tx => {
    const keys = await readFeedKeys(tx, viewer, query);
    const page = keys.slice(0, query.limit);
    const postIds = page.filter(row => row.type === "post").map(row => row.id);
    const eventIds = page.filter(row => row.type === "event").map(row => row.id);
    const events = eventIds.length ? await tx.select({
      event: teamFeedEvents, teamName: teams.name,
      firstName: users.firstName, lastName: users.lastName, username: users.username,
    }).from(teamFeedEvents).innerJoin(teams, eq(teams.id, teamFeedEvents.teamId))
      .leftJoin(users, eq(users.id, teamFeedEvents.actorId)).where(inArray(teamFeedEvents.id, eventIds)) : [];
    const reactions = await reactionSummaries(tx, viewer, postIds, eventIds);
    return { keys, page, postIds, events, reactions };
  }, { isolationLevel: "repeatable read" });
  // Existing hydration retains official FayaFlex attribution, route privacy,
  // personal-best flags and comments. Its visibility check runs again.
  const posts = await storage.getFeed(viewer, 50, 0, data.postIds);
  const byPost = new Map(posts.map(post => [post.id, post]));
  const byEvent = new Map(data.events.map(row => [row.event.id, row]));
  const items: TeamFeedItem[] = [];
  for (const key of data.page) {
    const base = { id: key.id, occurredAt: new Date(key.occurred_at).toISOString(),
      reactions: data.reactions.get(key.sort_key)! };
    if (key.type === "post") {
      const post = byPost.get(key.id);
      if (post) items.push({ ...base, type: "post",
        post: feedPostSchema.parse({ ...post, createdAt: post.createdAt.toISOString() }) });
    } else {
      const row = byEvent.get(key.id);
      if (row) items.push({ ...base, type: "event",
        event: teamEventSchema.parse({ ...row.event, occurredAt: row.event.occurredAt.toISOString() }),
        teamName: row.teamName,
        actorName: row.event.actorId
          ? [row.firstName, row.lastName].filter(Boolean).join(" ") || row.username || "Member" : null,
      });
    }
  }
  const last = data.page.at(-1);
  return teamFeedPageSchema.parse({ items,
    nextCursor: data.keys.length > query.limit && last
      ? { before: new Date(last.occurred_at).toISOString(), beforeKey: last.sort_key } : null });
}

export function teamFeedHandlers(
  read = readTeamFeed,
  save = (viewer: string, type: TargetType, id: string, reaction: z.infer<typeof reactionValue> | null) =>
    db.transaction(tx => saveReaction(tx, viewer, type, id, reaction)),
) {
  return {
    get: async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
      const query = feedQuery.safeParse(req.query);
      if (!query.success) return res.status(400).json({ message: "Invalid feed cursor" });
      try { return res.json(await read(req.user.id, query.data)); }
      catch (error) {
        if (error instanceof FeedAuthorNotVisible) {
          return res.status(403).json({ message: "Posts are only visible to teammates" });
        }
        return res.status(503).json({ message: "The team feed could not be loaded. Please retry." });
      }
    },
    put: async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
      const target = targetParams.safeParse(req.params);
      const body = reactionBody.safeParse(req.body);
      if (!target.success || !body.success) return res.status(400).json({ message: "Invalid reaction" });
      try {
        const result = await save(req.user.id, target.data.type, target.data.id, body.data.reaction);
        if (!result) return res.status(403).json({ message: "This feed item is not available to you" });
        return res.json(result);
      } catch { return res.status(503).json({ message: "The reaction could not be confirmed. Refresh before retrying." }); }
    },
  };
}

export function registerTeamFeedRoutes(app: Express) {
  const handlers = teamFeedHandlers();
  app.get("/api/team-feed", isAuthenticated, handlers.get);
  app.put("/api/team-feed/:type/:id/reaction", isAuthenticated, handlers.put);
}
