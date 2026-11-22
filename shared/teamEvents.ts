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

export const teamEventPageQuery = z.object({
  teamId: z.string().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(50).default(30),
  before: z.string().datetime().optional(),
  beforeId: z.string().min(1).max(100).optional(),
}).refine(q => Boolean(q.before) === Boolean(q.beforeId), {
  message: "Both cursor fields are required",
});
