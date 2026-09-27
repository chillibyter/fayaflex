import test from "node:test";
import assert from "node:assert/strict";
import {
  challengeInput, challengePatch, endCutoff, isDate, phase, requireEntryOpen,
  requirePlatformOwner, sastToday, scoreChallenge, splitPrize, validatePublish,
  type ScoreEntry, type ScoreVersion,
} from "./globalChallengeLogic";
import { insertUserSchema, insertActivitySchema } from "../shared/schema";
import { isConfiguredPlatformOwner } from "./globalChallengeLogic";

test("configured owner requires exact server-side account ID, not email or a partial match", () => {
  assert.equal(isConfiguredPlatformOwner("production-owner", "production-owner"), true);
  assert.equal(isConfiguredPlatformOwner("development-owner", "production-owner"), false);
  assert.equal(isConfiguredPlatformOwner("production", "production-owner"), false);
  assert.equal(isConfiguredPlatformOwner("production-owner", ""), false);
  assert.equal(isConfiguredPlatformOwner("", ""), false);
});

const draft = { title: "October challenge", description: "", startDate: "2026-10-01", endDate: "2026-10-14", teamPrizeCents: 10001, individualPrizeCents: 10001 };
const before = new Date("2026-09-30T21:59:59Z");
const after = new Date("2026-10-15T12:00:00Z");
const published = { ...draft, status: "published" as const };
const entry = (userId: string, teamId: string | null = null): ScoreEntry => ({ userId, userName: userId, teamId, teamName: teamId });
const version = (activityId: string, userId: string, calories: number, date = "2026-10-01", effectiveAt = "2026-10-01T12:00:00Z"): ScoreVersion =>
  ({ activityId, userId, calories, date, effectiveAt: new Date(effectiveAt) });

test("inclusive SAST window and exact phase boundaries", () => {
  assert.equal(endCutoff(draft.endDate).toISOString(), "2026-10-14T22:00:00.000Z");
  assert.equal(sastToday(new Date("2026-09-30T22:00:00Z")), "2026-10-01");
  assert.equal(phase(published, before), "upcoming");
  assert.equal(phase(published, new Date("2026-09-30T22:00:00Z")), "active");
  assert.equal(phase(published, new Date("2026-10-14T21:59:59Z")), "active");
  assert.equal(phase(published, endCutoff(draft.endDate)), "ended");
  for (const status of ["draft", "cancelled", "finalized"] as const) assert.equal(phase({ ...draft, status }, before), status);
});
test("strict validation rejects bad dates, inverted range, fractional or negative prizes and role/status input", () => {
  assert.equal(isDate("2026-02-30"), false);
  assert.equal(isDate("2028-02-29"), true);
  for (const patch of [{ endDate: "2026-09-01" }, { startDate: "2026-02-30" }, { teamPrizeCents: -1 }, { individualPrizeCents: 1.2 }, { isPlatformOwner: true }, { status: "published" }]) {
    assert.equal(challengeInput.safeParse({ ...draft, ...patch }).success, false);
  }
  assert.equal(challengePatch.safeParse({ createdBy: "attacker" }).success, false);
  assert.equal(challengeInput.safeParse({ ...draft, teamPrizeCents: 0 }).success, true);
  assert.throws(() => validatePublish({ ...draft, teamPrizeCents: 0 }, before));
  assert.throws(() => validatePublish(draft, after));
  validatePublish(draft, before);
});
test("owner gate does not accept truthy values; signup and activity fields exclude privileged metadata", () => {
  assert.throws(() => requirePlatformOwner(false));
  assert.throws(() => requirePlatformOwner(undefined));
  assert.throws(() => requirePlatformOwner("true" as unknown as boolean));
  requirePlatformOwner(true);
  assert.equal("isPlatformOwner" in insertUserSchema.parse({ username: "tester", password: "secret123", email: "a@example.com", isPlatformOwner: true }), false);
  assert.equal(insertActivitySchema.safeParse({ date: "2026-10-01", calories: -1 }).success, false);
});
test("entry changes freeze at the start, and only published upcoming accepts entry", () => {
  requireEntryOpen(published, before);
  assert.throws(() => requireEntryOpen(published, new Date("2026-09-30T22:00:00Z")));
  assert.throws(() => requireEntryOpen({ ...published, status: "draft" }, before));
  assert.throws(() => requireEntryOpen(published, after));
});
test("daily max rather than sum, out-of-window/future/negative/late values excluded", () => {
  const result = scoreChallenge([entry("a")], [
    version("1", "a", 100), version("2", "a", 200), version("3", "a", 50, "2026-10-02"),
    version("4", "a", 900, "2026-09-30"), version("5", "a", 900, "2026-10-15"),
    version("6", "a", -1), version("7", "a", NaN),
    version("8", "a", 999, "2026-10-14", "2026-10-14T22:00:00Z"),
  ], draft.startDate, draft.endDate, after);
  assert.equal(result.individuals[0].calories, 250);
  const live = scoreChallenge([entry("a")], [version("1", "a", 100, "2026-10-02")], draft.startDate, draft.endDate, new Date("2026-10-01T20:00:00Z"));
  assert.equal(live.individuals[0].calories, 0);
});
test("late health sync preserves the last pre-deadline version instead of dropping or inflating it", () => {
  const history = [
    version("same", "a", 100, "2026-10-14", "2026-10-14T10:00:00Z"),
    version("same", "a", 200, "2026-10-14", "2026-10-14T21:59:59Z"),
  ];
  const current = version("same", "a", 900, "2026-10-14", "2026-10-15T10:00:00Z");
  const run = (rows: ScoreVersion[]) => scoreChallenge([entry("a")], rows, draft.startDate, draft.endDate, after).individuals[0].calories;
  assert.equal(run([...history, current]), 200);
  assert.equal(run([...history].reverse()), 200); // archived deletion also retains score
});
test("all registered entrants form team denominator; ties share ranks; solo entrants still compete", () => {
  const result = scoreChallenge([entry("a", "one"), entry("b", "one"), entry("c", "two"), entry("d")], [
    version("1", "a", 200), version("2", "c", 100), version("3", "d", 200),
  ], draft.startDate, draft.endDate, after);
  assert.deepEqual(result.individuals.map(v => v.rank), [1, 1, 3, 4]);
  assert.deepEqual(result.teams.map(v => v.averageCalories), [100, 100]);
  assert.deepEqual(result.teams.map(v => v.rank), [1, 1]);
  assert.equal(result.teams[0].memberCount, 2);
  assert.equal(result.entriesCount, 4);
});
test("equal whole-cent prize shares never exceed budget, remainder unallocated and zero scores excluded", () => {
  assert.deepEqual(splitPrize(["a", "b"], 10001), { winnerIds: ["a", "b"], prizeCents: 10001, shareCents: 5000, remainderCents: 1 });
  const zero = scoreChallenge([entry("a", "team")], [], draft.startDate, draft.endDate, after);
  const winners = zero.individuals.filter(v => v.rank === 1 && v.calories > 0).map(v => v.userId);
  assert.equal(splitPrize(winners, 100).shareCents, 0);
});