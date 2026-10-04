import { and, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "./db";
import { activities, activityScoreRevisions, feedPosts, healthCalorieCorrections, syncedWorkouts, users } from "../shared/schema";
import { ChallengeError, isConfiguredPlatformOwner, requirePlatformOwner } from "./globalChallengeLogic";

const date = "2026-10-04";
const source = "apple_health";
const calories = 199;
const base = { date, source, calories };

/** Shared with sync: serialize updates to one user's source/day, including missing rows. */
export async function lockHealthDay(tx: any, userId: string, provider: string, day: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${userId}), hashtext(${`${provider}:${day}`}))`);
}

export function correctedIncomingCalories(raw: number, deductions: number) {
  return Math.max(0, raw - deductions);
}

// Deliberately scoped to the requested correction, not an arbitrary calorie editor.
// The authenticated platform owner can only correct their own matching workout.
export async function boxingCorrection(userId: string, confirmation?: { confirmation?: unknown; postId?: unknown }) {
  return db.transaction(async tx => {
    const [actor] = await tx.select({ id: users.id, owner: users.isPlatformOwner }).from(users).where(eq(users.id, userId));
    if (!actor) throw new ChallengeError(401, "Sign in before correcting this workout.");
    requirePlatformOwner(actor.owner === true || isConfiguredPlatformOwner(actor.id));
    if (confirmation && (confirmation.confirmation !== "REMOVE_BOXING_199_AND_POST" || typeof confirmation.postId !== "string")) {
      throw new ChallengeError(400, "Review and confirm the 199-calorie boxing correction first.");
    }
    await lockHealthDay(tx, userId, source, date);
    const prior = await tx.select().from(healthCalorieCorrections).where(and(
      eq(healthCalorieCorrections.userId, userId), eq(healthCalorieCorrections.source, source),
      eq(healthCalorieCorrections.date, date),
    ));
    if (prior.length) {
      const saved = prior.find(row => row.calories === calories);
      if (!saved || (confirmation && confirmation.postId !== saved.postId)) {
        throw new ChallengeError(409, "A different correction exists. No further deduction was made.");
      }
      return { ...base, status: "applied", postId: saved.postId, before: saved.beforeCalories, after: saved.afterCalories };
    }

    const matches = await tx.select({ post: feedPosts, sync: syncedWorkouts }).from(feedPosts)
      .innerJoin(syncedWorkouts, and(eq(syncedWorkouts.feedPostId, feedPosts.id), eq(syncedWorkouts.userId, feedPosts.userId)))
      .where(and(
        eq(feedPosts.userId, userId), eq(syncedWorkouts.source, source),
        gte(feedPosts.createdAt, new Date(`${date}T00:00:00+02:00`)),
        lt(feedPosts.createdAt, new Date("2026-10-05T00:00:00+02:00")),
      ));
    const candidates = matches.filter(({ post }) =>
      /^Completed a Boxing workout\n/i.test(post.content) && /(?:^|[•\n])\s*199 cal(?:\s|$)/.test(post.content));
    const daily = await tx.select().from(activities).where(and(
      eq(activities.userId, userId), eq(activities.source, source), eq(activities.date, date),
    )).for("update");
    if (candidates.length !== 1 || daily.length !== 1 || daily[0].calories < calories) {
      if (confirmation) throw new ChallengeError(409, "The matching workout or daily total changed. Refresh correction status; nothing was deducted.");
      return { ...base, status: "unavailable", message: "No unambiguous 199-calorie boxing post and Apple Health daily total were found for your account on 4 October." };
    }
    const { post, sync } = candidates[0];
    const activity = daily[0];
    const result = { ...base, status: "ready", postId: post.id, before: activity.calories, after: activity.calories - calories };
    if (!confirmation) return result;
    if (confirmation.postId !== post.id) throw new ChallengeError(409, "The workout changed. Refresh and review the correction again.");
    const now = new Date();
    const effectiveAt = activity.updatedAt ?? activity.createdAt;
    if (effectiveAt) await tx.insert(activityScoreRevisions).values({
      activityId: activity.id, userId, date, calories: activity.calories,
      source, attachmentUrl: activity.attachmentUrl, effectiveAt, supersededAt: now,
    });
    await tx.insert(healthCalorieCorrections).values({
      postId: post.id, userId, source, externalId: sync.externalId, date, calories,
      beforeCalories: result.before, afterCalories: result.after, actorId: userId,
    });
    await tx.update(activities).set({ calories: result.after, updatedAt: now }).where(eq(activities.id, activity.id));
    // Keep the reservation; cleanup skips null feedPostId. The ledger additionally
    // blocks reposts if the reservation is ever pruned by another process.
    await tx.update(syncedWorkouts).set({ feedPostId: null }).where(eq(syncedWorkouts.id, sync.id));
    await tx.delete(feedPosts).where(and(eq(feedPosts.id, post.id), eq(feedPosts.userId, userId)));
    return { ...result, status: "applied" };
  });
}