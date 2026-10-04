import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db, pool } from "./db";
import { storage } from "./storage";
import { boxingCorrection } from "./boxingCorrection";
import { activities, activityScoreRevisions, feedPosts, healthCalorieCorrections, syncedWorkouts, users } from "../shared/schema";

test("authenticated correction: isolation, atomicity, retries, sync and repost exclusion", async t => {
  const userId = `correction-test-${randomUUID()}`;
  const otherId = `correction-test-${randomUUID()}`;
  const memberId = `correction-test-${randomUUID()}`;
  const postId = randomUUID();
  const externalId = randomUUID();
  const scope = and(eq(activities.userId, userId), eq(activities.source, "apple_health"), eq(activities.date, "2026-10-04"));
  try {
    await db.insert(users).values([
      { id: userId, username: userId, email: `${userId}@example.invalid`, isPlatformOwner: true },
      { id: otherId, username: otherId, email: `${otherId}@example.invalid`, isPlatformOwner: true },
      { id: memberId, username: memberId, email: `${memberId}@example.invalid`, isPlatformOwner: false },
    ]);
    await db.insert(activities).values({ userId, date: "2026-10-04", calories: 1200, steps: 9000, source: "apple_health", workoutType: "hiking" });
    await db.insert(feedPosts).values({
      id: postId, userId, content: "Completed a Boxing workout\n38 min • 0.12 km • 199 cal • 66 bpm avg",
      createdAt: new Date("2026-10-04T16:35:54Z"),
    });
    await db.insert(syncedWorkouts).values({ userId, source: "apple_health", externalId, feedPostId: postId });
    const confirmation = { confirmation: "REMOVE_BOXING_199_AND_POST", postId };

    await t.test("rejects missing accounts, members, missing confirmation and cross-account targeting", async () => {
      await assert.rejects(boxingCorrection("nonexistent-correction-user"), { status: 401 });
      await assert.rejects(boxingCorrection(memberId, confirmation), { status: 403 });
      await assert.rejects(boxingCorrection(userId, {}), { status: 400 });
      await assert.rejects(boxingCorrection(otherId, confirmation), { status: 409 });
      assert.equal((await boxingCorrection(otherId)).status, "unavailable");
      await assert.rejects(boxingCorrection(userId, { ...confirmation, postId: "wrong-post" }), { status: 409 });
      assert.equal((await db.select().from(activities).where(scope))[0].calories, 1200);
      assert.equal((await db.select().from(healthCalorieCorrections).where(eq(healthCalorieCorrections.userId, userId))).length, 0);
    });
    await t.test("preview has no mutation; repeated/concurrent confirmation deducts once", async () => {
      const preview = await boxingCorrection(userId);
      assert.equal(preview.status, "ready");
      assert.equal(preview.before, 1200);
      assert.equal(preview.after, 1001);
      const results = await Promise.all([boxingCorrection(userId, confirmation), boxingCorrection(userId, confirmation)]);
      assert.ok(results.every(result => result.status === "applied"));
      const [activity] = await db.select().from(activities).where(scope);
      assert.equal(activity.calories, 1001);
      assert.equal(activity.steps, 9000);
      assert.equal(activity.workoutType, "hiking");
      assert.equal((await db.select().from(feedPosts).where(eq(feedPosts.id, postId))).length, 0);
      assert.equal((await db.select().from(healthCalorieCorrections).where(eq(healthCalorieCorrections.userId, userId))).length, 1);
      assert.equal((await db.select().from(activityScoreRevisions).where(eq(activityScoreRevisions.userId, userId)))[0].calories, 1200);
      assert.equal((await boxingCorrection(userId)).status, "applied");
    });
    await t.test("same and lower raw totals cannot restore the deduction; new calories still count", async () => {
      for (const raw of [1200, 1100, 1400]) {
        await storage.syncHealthActivities(userId, "apple_health", [{ date: "2026-10-04", calories: raw, steps: 9000 }]);
      }
      assert.equal((await db.select().from(activities).where(scope))[0].calories, 1201);
      await Promise.all([
        boxingCorrection(userId, confirmation),
        storage.syncHealthActivities(userId, "apple_health", [{ date: "2026-10-04", calories: 1500, steps: 9000 }]),
      ]);
      assert.equal((await db.select().from(activities).where(scope))[0].calories, 1301);
    });
    await t.test("other dates and sources are unchanged; corrected workout cannot repost after reservation removal", async () => {
      await storage.syncHealthActivities(userId, "apple_health", [{ date: "2026-10-05", calories: 199, steps: 1 }]);
      await storage.syncHealthActivities(userId, "android_health", [{ date: "2026-10-04", calories: 199, steps: 1 }]);
      const rows = await db.select().from(activities).where(eq(activities.userId, userId));
      assert.equal(rows.find(row => row.date === "2026-10-05")?.calories, 199);
      assert.equal(rows.find(row => row.source === "android_health")?.calories, 199);
      await db.delete(syncedWorkouts).where(eq(syncedWorkouts.userId, userId));
      assert.deepEqual(await storage.recordSyncedWorkout(userId, "apple_health", externalId, null), { alreadyExisted: true });
    });
  } finally {
    for (const id of [userId, otherId, memberId]) {
      await db.delete(activityScoreRevisions).where(eq(activityScoreRevisions.userId, id));
      await db.delete(users).where(eq(users.id, id));
    }
  }
});
test.after(async () => { await pool.end(); });