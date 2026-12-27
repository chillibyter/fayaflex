import { recordFirstReply } from "./inviteOutcomes";
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./db";
import { readWorkoutSuggestion, rememberWorkoutInTransaction, shareWorkoutInTransaction,
  workoutSharingHandlers, WorkoutShareError } from "./workoutSharing";
import { workoutSharePrompt } from "../shared/workoutSharing";

after(async () => { await pool.end(); });
const now = new Date("2026-11-22T10:00:00Z");
const input = {
  userId: "viewer", source: "apple_health", externalId: "workout-one",
  workoutType: "Walking", durationMinutes: 30, calories: 150,
  content: "Completed a Walking workout\n30 min • 150 cal", occurredAt: now,
  routePolyline: "privacy-processed-only", routePrivacy: "fuzzed",
};
function response() {
  return { code: 200, body: null as any, setHeader() {},
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; } };
}
test("workout prompt shows real supplied metrics, omitting absent values", () => {
  const candidate = { ...input, id: "c", occurredAt: now.toISOString() };
  assert.equal(workoutSharePrompt(candidate), "Share your Walking session (30 min, 150 cal)?");
  assert.equal(workoutSharePrompt({ ...candidate, calories: null }), "Share your Walking session (30 min)?");
  assert.equal(workoutSharePrompt({ ...candidate, calories: 0, durationMinutes: null }), "Share your Walking session?");
});
test("unauthenticated read and write never access candidates", async () => {
  let called = false;
  const handlers = workoutSharingHandlers(async () => { called = true; return null; },
    async () => { called = true; return { id: "p", created: true }; });
  for (const handler of [handlers.get, handlers.post]) {
    const res = response();
    await handler({ params: {}, body: {} } as any, res as any);
    assert.equal(res.code, 401);
  }
  assert.equal(called, false);
});
test("caption, uploaded image and account identity are validated", async () => {
  const calls: unknown[] = [];
  const handlers = workoutSharingHandlers(undefined, async (user, id, options) => {
    calls.push([user, id, options]); return { id: "saved-post", created: true };
  });
  for (const body of [{ content: "" }, { content: "x".repeat(2001) },
    { content: "Hi", userId: "victim" }, { content: "Hi", imageUrl: "javascript:alert(1)" }]) {
    const res = response();
    await handlers.post({ user: { id: "viewer" }, params: { id: "candidate" }, body } as any, res as any);
    assert.equal(res.code, 400);
  }
  const res = response();
  await handlers.post({ user: { id: "viewer" }, params: { id: "candidate" },
    body: { content: "Hi", imageUrl: "data:image/webp;base64,AAAA" } } as any, res as any);
  assert.equal(res.code, 200); assert.equal(calls.length, 1);
  assert.deepEqual(calls[0], ["viewer", "candidate", { content: "Hi", imageUrl: "data:image/webp;base64,AAAA" }]);
});
test("stale/excluded candidates fail explicitly and unknown failures are sanitized", async () => {
  for (const error of [new WorkoutShareError(409, "Workout changed"), new Error("private database detail")]) {
    const handlers = workoutSharingHandlers(undefined, async () => { throw error; });
    const res = response();
    await handlers.post({ user: { id: "viewer" }, params: { id: "candidate" },
      body: { content: "Share" } } as any, res as any);
    assert.equal(res.code, error instanceof WorkoutShareError ? 409 : 503);
    assert.ok(!JSON.stringify(res.body).includes("private database detail"));
  }
});
test("database: candidates, ownership, automatic/manual races, retries, exclusions and rollback", {
  skip: process.env.WORKOUT_SHARE_DB_TEST !== "1",
}, async () => {
  const rollback = new Error("ROLLBACK_FIXTURES");
  try {
    await db.transaction(async tx => {
      for (const table of ["workout_share_candidates", "feed_posts", "synced_workouts", "health_calorie_corrections", "activities", "invite_posts", "invite_acceptances", "team_members", "teams", "users", "feed_post_comments"]) {
        await tx.execute(sql.raw(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES INCLUDING CONSTRAINTS) ON COMMIT DROP`));
      }
      await tx.execute(sql`INSERT INTO users(id,username,email) VALUES ('peer','peer','peer@sample.local')`);
      await tx.execute(sql`INSERT INTO teams(id,name,owner_id,invite_code) VALUES ('a','A','peer','fixture')`);
      await tx.execute(sql`INSERT INTO team_members(id,team_id,user_id) VALUES ('joined','a','viewer'),('other','a','peer')`);
      await tx.execute(sql`INSERT INTO invite_acceptances(membership_id) VALUES ('joined')`);
      const commentOn = async (post: string) => {
        await tx.execute(sql`INSERT INTO feed_post_comments(id,post_id,user_id,content) VALUES (${post},${post},'peer','Well done')`);
        await recordFirstReply(tx, post);
        return (await tx.execute(sql`SELECT replied_at FROM invite_acceptances`)).rows[0].replied_at;
      };
      const candidate = await rememberWorkoutInTransaction(tx, input);
      assert.equal((await rememberWorkoutInTransaction(tx, input)).id, candidate.id);
      assert.equal((await readWorkoutSuggestion(tx, "viewer", now))!.id, candidate.id);
      assert.equal(await readWorkoutSuggestion(tx, "stranger", now), null);
      await assert.rejects(shareWorkoutInTransaction(tx, "stranger", candidate.id, {}, now),
        (e: any) => e.status === 404);
      const posted = await shareWorkoutInTransaction(tx, "viewer", candidate.id, { automatic: true }, now);
      assert.equal(posted.created, true);
      const retried = await shareWorkoutInTransaction(tx, "viewer", candidate.id, { content: "Custom caption" }, now);
      assert.deepEqual(retried, { id: posted.id, created: false });
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      const second = await rememberWorkoutInTransaction(tx, { ...input, externalId: "workout-two" });
      const manualFirst = await shareWorkoutInTransaction(tx, "viewer", second.id, { content: "My caption" }, now);
      assert.equal(manualFirst.created, true);
      assert.deepEqual(await shareWorkoutInTransaction(tx, "viewer", second.id, { automatic: true }, now),
        { id: manualFirst.id, created: false });
      assert.equal(await commentOn(posted.id), null, "automatic post stays excluded after a manual retry");
      assert.ok(await commentOn(manualFirst.id), "manually shared workout earns a first reply");
      const saved = await tx.execute(sql`SELECT content, route_polyline, created_at FROM feed_posts WHERE id = ${manualFirst.id}`);
      assert.equal(saved.rows[0].content, "My caption");
      assert.equal(saved.rows[0].route_polyline, "privacy-processed-only");
      assert.equal(new Date(saved.rows[0].created_at as string).toISOString(), now.toISOString());
      // Removing an intentional post does not resurrect it as a suggestion.
      await tx.execute(sql`DELETE FROM feed_posts WHERE id = ${manualFirst.id}`);
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      const excluded = await rememberWorkoutInTransaction(tx, { ...input, externalId: "excluded" });
      await tx.execute(sql`INSERT INTO health_calorie_corrections(post_id,user_id,source,external_id,date,
        calories,before_calories,after_calories,actor_id)
        VALUES ('excluded-post','viewer','apple_health','excluded','2026-11-22',150,300,150,'owner')`);
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      await assert.rejects(shareWorkoutInTransaction(tx, "viewer", excluded.id, {}, now), (e: any) => e.status === 409);
      const old = await rememberWorkoutInTransaction(tx, { ...input, externalId: "old", occurredAt: new Date("2026-11-01T10:00:00Z") });
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      await assert.rejects(shareWorkoutInTransaction(tx, "viewer", old.id, {}, now), (e: any) => e.status === 409);
      const pending = await rememberWorkoutInTransaction(tx, { ...input, externalId: "legacy-reservation" });
      await tx.execute(sql`INSERT INTO synced_workouts(user_id,source,external_id)
        VALUES ('viewer','apple_health','legacy-reservation')`);
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      await assert.rejects(shareWorkoutInTransaction(tx, "viewer", pending.id, {}, now), (e: any) => e.status === 409);
      const retry = await rememberWorkoutInTransaction(tx, { ...input, externalId: "rollback" });
      await assert.rejects(tx.transaction(async inner => {
        await shareWorkoutInTransaction(inner, "viewer", retry.id, {}, now);
        throw new Error("network-independent transaction failure");
      }), /transaction failure/);
      assert.equal((await readWorkoutSuggestion(tx, "viewer", now))!.id, retry.id);
      assert.equal((await shareWorkoutInTransaction(tx, "viewer", retry.id, {}, now)).created, true);
      // Manual rows must still exist and match the recorded version.
      await tx.execute(sql`INSERT INTO activities(id,user_id,date,workout_type,calories,duration_minutes,created_at)
        VALUES ('manual','viewer','2026-11-22','Walking',150,30,${now})`);
      const manual = await rememberWorkoutInTransaction(tx, {
        ...input, source: "manual_entry", externalId: "manual", activityId: "manual", activityVersion: now,
      });
      assert.equal((await readWorkoutSuggestion(tx, "viewer", now))!.id, manual.id);
      await tx.execute(sql`UPDATE activities SET updated_at = ${new Date(now.getTime() + 1000)} WHERE id = 'manual'`);
      assert.equal(await readWorkoutSuggestion(tx, "viewer", now), null);
      await assert.rejects(shareWorkoutInTransaction(tx, "viewer", manual.id, {}, now), (e: any) => e.status === 409);
      throw rollback;
    });
  } catch (error) { if (error !== rollback) throw error; }
});
