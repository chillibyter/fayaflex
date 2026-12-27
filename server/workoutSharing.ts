import { linkComposerPost } from "./inviteOutcomes";
import type { Express, Request, Response } from "express";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { activities, feedPosts, healthCalorieCorrections, syncedWorkouts, workoutShareCandidates } from "../shared/schema";
import { workoutShareCandidateSchema } from "../shared/workoutSharing";
import { lockHealthDay } from "./boxingCorrection";
import { sastToday } from "./globalChallengeLogic";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type CandidateInput = Omit<typeof workoutShareCandidates.$inferInsert, "id" | "postedId" | "createdAt">;
const week = 7 * 24 * 60 * 60 * 1000;

export class WorkoutShareError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export async function rememberWorkout(input: CandidateInput) {
  return db.transaction(tx => rememberWorkoutInTransaction(tx, input));
}
export async function rememberWorkoutInTransaction(tx: Tx, input: CandidateInput) {
  const [candidate] = await tx.insert(workoutShareCandidates).values(input)
    .onConflictDoNothing({ target: [workoutShareCandidates.userId, workoutShareCandidates.source, workoutShareCandidates.externalId] })
    .returning();
  if (candidate) return candidate;
  const [existing] = await tx.select().from(workoutShareCandidates).where(and(
    eq(workoutShareCandidates.userId, input.userId), eq(workoutShareCandidates.source, input.source),
    eq(workoutShareCandidates.externalId, input.externalId)));
  return existing;
}

export async function readWorkoutSuggestion(tx: Tx, userId: string, now = new Date()) {
  const [row] = await tx.select().from(workoutShareCandidates).where(and(
    eq(workoutShareCandidates.userId, userId), isNull(workoutShareCandidates.postedId),
    gte(workoutShareCandidates.occurredAt, new Date(now.getTime() - week)),
    lte(workoutShareCandidates.occurredAt, now),
    sql`(${workoutShareCandidates.durationMinutes} > 0 OR ${workoutShareCandidates.calories} > 0)`,
    sql`NOT EXISTS (SELECT 1 FROM health_calorie_corrections c WHERE c.user_id = ${userId}
      AND c.source = ${workoutShareCandidates.source} AND c.external_id = ${workoutShareCandidates.externalId})`,
    sql`(${workoutShareCandidates.activityId} IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM synced_workouts s WHERE s.user_id = ${userId}
      AND s.source = ${workoutShareCandidates.source} AND s.external_id = ${workoutShareCandidates.externalId}))`,
    sql`(${workoutShareCandidates.activityId} IS NULL OR EXISTS (
      SELECT 1 FROM activities a WHERE a.id = ${workoutShareCandidates.activityId}
      AND a.user_id = ${userId} AND date_trunc('milliseconds', coalesce(a.updated_at, a.created_at)) = ${workoutShareCandidates.activityVersion}))`,
  )).orderBy(desc(workoutShareCandidates.occurredAt), desc(workoutShareCandidates.id)).limit(1);
  return row ? workoutShareCandidateSchema.parse({
    id: row.id, workoutType: row.workoutType, durationMinutes: row.durationMinutes,
    calories: row.calories, content: row.content, occurredAt: row.occurredAt.toISOString(),
  }) : null;
}

/** Both automatic and confirmed sharing use this transaction. Unique ledger
 * reservation, post insert and candidate completion either all commit or none.
 */
export async function shareWorkoutInTransaction(
  tx: Tx, userId: string, candidateId: string,
  options: { content?: string; imageUrl?: string | null; automatic?: boolean } = {}, now = new Date(),
) {
  const [identity] = await tx.select().from(workoutShareCandidates).where(and(
    eq(workoutShareCandidates.id, candidateId), eq(workoutShareCandidates.userId, userId)));
  if (!identity) throw new WorkoutShareError(404, "Workout suggestion is no longer available");
  await lockHealthDay(tx, userId, identity.source, sastToday(identity.occurredAt));
  const [candidate] = await tx.select().from(workoutShareCandidates).where(and(
    eq(workoutShareCandidates.id, candidateId), eq(workoutShareCandidates.userId, userId))).for("update");
  if (!candidate) throw new WorkoutShareError(404, "Workout suggestion is no longer available");
  const [excluded] = await tx.select({ id: healthCalorieCorrections.postId }).from(healthCalorieCorrections).where(and(
    eq(healthCalorieCorrections.userId, userId), eq(healthCalorieCorrections.source, candidate.source),
    eq(healthCalorieCorrections.externalId, candidate.externalId)));
  if (excluded) throw new WorkoutShareError(409, "This workout was excluded and cannot be shared");
  if (candidate.postedId) return { id: candidate.postedId, created: false };
  if (!options.automatic && (candidate.occurredAt.getTime() < now.getTime() - week || candidate.occurredAt > now)) {
    throw new WorkoutShareError(409, "This suggestion has expired. Refresh your workouts");
  }
  if (candidate.activityId) {
    const [activity] = await tx.select().from(activities).where(and(
      eq(activities.id, candidate.activityId), eq(activities.userId, userId))).for("update");
    if (!activity || (activity.updatedAt ?? activity.createdAt)?.getTime() !== candidate.activityVersion?.getTime()) {
      throw new WorkoutShareError(409, "This workout changed. Refresh before sharing");
    }
  } else {
    const reservation = await tx.insert(syncedWorkouts).values({
      userId, source: candidate.source, externalId: candidate.externalId, feedPostId: null,
    }).onConflictDoNothing().returning({ id: syncedWorkouts.id });
    if (!reservation.length) {
      const [existing] = await tx.select().from(syncedWorkouts).where(and(
        eq(syncedWorkouts.userId, userId), eq(syncedWorkouts.source, candidate.source),
        eq(syncedWorkouts.externalId, candidate.externalId)));
      if (existing?.feedPostId) {
        await tx.update(workoutShareCandidates).set({ postedId: existing.feedPostId }).where(eq(workoutShareCandidates.id, candidateId));
        return { id: existing.feedPostId, created: false };
      }
      throw new WorkoutShareError(409, "Automatic sharing is still pending. Refresh before retrying");
    }
  }
  const [post] = await tx.insert(feedPosts).values({
    userId, content: options.content ?? candidate.content,
    imageUrl: options.automatic ? candidate.imageUrl : options.imageUrl ?? null,
    routePolyline: candidate.routePolyline, routePrivacy: candidate.routePrivacy,
    // Preserve existing manual-post timing and synced-workout backdating.
    createdAt: candidate.activityId ? now : new Date(Math.min(candidate.occurredAt.getTime(), now.getTime())),
  }).returning({ id: feedPosts.id });
  if (!options.automatic) await linkComposerPost(tx, post.id);
  await tx.update(workoutShareCandidates).set({ postedId: post.id }).where(eq(workoutShareCandidates.id, candidateId));
  if (!candidate.activityId) {
    await tx.update(syncedWorkouts).set({ feedPostId: post.id }).where(and(
      eq(syncedWorkouts.userId, userId), eq(syncedWorkouts.source, candidate.source),
      eq(syncedWorkouts.externalId, candidate.externalId)));
  }
  return { id: post.id, created: true };
}

export async function shareWorkout(userId: string, id: string, options: Parameters<typeof shareWorkoutInTransaction>[3] = {}) {
  return db.transaction(tx => shareWorkoutInTransaction(tx, userId, id, options));
}
const bodySchema = z.object({
  content: z.string().trim().min(1).max(2000),
  imageUrl: z.string().max(12_000_000)
    .regex(/^(?:\/uploads\/[^?#]+|data:image\/webp;base64,[A-Za-z0-9+/=]+)$/).nullable().optional(),
}).strict();
export function workoutSharingHandlers(
  read = (userId: string) => db.transaction(tx => readWorkoutSuggestion(tx, userId)),
  share = shareWorkout,
) {
  return {
    get: async (req: Request, res: Response) => {
      res.setHeader("Cache-Control", "private, no-store");
      if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
      try { return res.json({ candidate: await read(req.user.id) }); }
      catch { return res.status(503).json({ message: "Workout suggestions could not be loaded" }); }
    },
    post: async (req: Request, res: Response) => {
      if (!req.user?.id) return res.status(401).json({ message: "Authentication required" });
      const input = bodySchema.safeParse(req.body);
      if (!input.success || !req.params.id || req.params.id.length > 100) {
        return res.status(400).json({ message: "Use a caption up to 2,000 characters and a valid uploaded photo" });
      }
      try { return res.json(await share(req.user.id, req.params.id, input.data)); }
      catch (error) {
        if (error instanceof WorkoutShareError) return res.status(error.status).json({ message: error.message });
        return res.status(503).json({ message: "Sharing could not be confirmed. Your draft can be retried safely" });
      }
    },
  };
}
export function registerWorkoutSharingRoutes(app: Express) {
  const handlers = workoutSharingHandlers();
  app.get("/api/workout-share-candidates", isAuthenticated, handlers.get);
  app.post("/api/workout-share-candidates/:id/share", isAuthenticated, handlers.post);
}
