import { z } from "zod";

export const teamEventKind = z.enum(["personal_record", "rank_change", "join", "challenge_start"]);
export const teamEventSchema = z.object({
  id: z.string(),
  teamId: z.string(),
  actorId: z.string().nullable(),
  kind: teamEventKind,
  title: z.string(),
  detail: z.string(),
  occurredAt: z.string().datetime(),
});
export type TeamEvent = z.infer<typeof teamEventSchema>;

export const reactionValue = z.enum(["strong", "fire", "clap"]);
export const reactionSummarySchema = z.object({
  counts: z.object({ strong: z.number().int().nonnegative(), fire: z.number().int().nonnegative(), clap: z.number().int().nonnegative() }),
  selection: reactionValue.nullable(),
});
export const feedPostSchema = z.object({
  id: z.string(), userId: z.string(), content: z.string(), createdAt: z.string(),
  imageUrl: z.string().nullable().optional(), isOfficial: z.boolean().optional(), canDelete: z.boolean().optional(),
  user: z.object({
    id: z.string(), username: z.string(),
    firstName: z.string().nullable().optional(), lastName: z.string().nullable().optional(),
    profileImageUrl: z.string().nullable().optional(), avatarId: z.string().nullable().optional(),
    team: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
  }),
  likeCount: z.number(), commentCount: z.number(), likedByMe: z.boolean(),
  personalBests: z.object({ calories: z.boolean().optional(), distance: z.boolean().optional(),
    duration: z.boolean().optional(), steps: z.boolean().optional(), elevation: z.boolean().optional() }).optional(),
  routePolyline: z.string().nullable().optional(),
  routePrivacy: z.enum(["exact", "fuzzed", "hidden"]).nullable().optional(),
});
export const teamFeedItemSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("post"), id: z.string(), occurredAt: z.string().datetime(),
    post: feedPostSchema, reactions: reactionSummarySchema }),
  z.object({ type: z.literal("event"), id: z.string(), occurredAt: z.string().datetime(),
    event: teamEventSchema, teamName: z.string(), actorName: z.string().nullable(), reactions: reactionSummarySchema }),
]);
export const teamFeedCursorSchema = z.object({ before: z.string().datetime(), beforeKey: z.string().min(1).max(150) });
export const teamFeedPageSchema = z.object({
  items: z.array(teamFeedItemSchema), nextCursor: teamFeedCursorSchema.nullable(),
});
export type TeamFeedItem = z.infer<typeof teamFeedItemSchema>;
export type TeamFeedPage = z.infer<typeof teamFeedPageSchema>;

export const teamEventPageQuery = z.object({
  teamId: z.string().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  before: z.string().datetime().optional(),
  beforeId: z.string().min(1).max(100).optional(),
}).refine(q => Boolean(q.before) === Boolean(q.beforeId), {
  message: "Both cursor fields are required",
});
