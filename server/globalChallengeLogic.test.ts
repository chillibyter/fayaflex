import test from "node:test";
import assert from "node:assert/strict";
import {
  challengeInput, challengePatch, endCutoff, globalChallengeRules, isDate, phase, requireEntryOpen, requireJoinOpen,
  requirePlatformOwner, sastToday, scoreChallenge, splitPrize, validatePublish,
  activityReviewInput, eligibleVersions, needsActivityReview, prizeEligibility, requirePrizeEligibility,
  type ScoreEntry, type ScoreVersion,
} from "./globalChallengeLogic";
import { insertUserSchema, insertActivitySchema } from "../shared/schema";
import { isConfiguredPlatformOwner } from "./globalChallengeLogic";
import { challengeEntryCutoff, registrationCutoffDate } from "../shared/globalChallenge";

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
const published = { ...draft, id: "unrelated-challenge", status: "published" as const };
const october = { ...published, id: "146c2824-b499-4d5c-bcb0-dde9a6d785db" };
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
test("new entrants can join until submissions close, but changes stay frozen from the start", () => {
  requireJoinOpen(published, before);
  requireJoinOpen(published, new Date("2026-09-30T22:00:00Z"));
  requireJoinOpen(published, new Date(endCutoff(published.endDate).getTime() - 1));
  assert.throws(() => requireJoinOpen(published, endCutoff(published.endDate)));
  assert.throws(() => requireJoinOpen({ ...published, status: "draft" }, before));
  assert.throws(() => requireJoinOpen({ ...published, status: "finalized" }, before));
  assert.throws(() => requireEntryOpen(published, new Date("2026-09-30T22:00:00Z")));
});
test("October-only registration stays open during active scoring through 6 October SAST, then freezes exactly at midnight", () => {
  assert.equal(registrationCutoffDate(october), "2026-10-07");
  assert.equal(challengeEntryCutoff(october).toISOString(), "2026-10-06T22:00:00.000Z");
  assert.equal(phase(october, new Date("2026-10-06T21:59:59.999Z")), "active");
  requireEntryOpen(october, new Date("2026-09-30T22:00:00Z"));
  requireEntryOpen(october, new Date("2026-10-06T21:59:59.999Z"));
  assert.throws(() => requireEntryOpen(october, new Date("2026-10-06T22:00:00Z")));
  assert.throws(() => requireEntryOpen({ ...october, status: "cancelled" }, new Date("2026-10-02T00:00:00Z")));
  // Neither identical dates on another challenge nor a forged response field extends entry.
  for (const other of [
    published, { ...october, id: "other-id" },
    { ...october, startDate: "2026-10-02" },
    { ...october, endDate: "2026-10-15" },
    { ...published, registrationCutoffDate: "2026-10-07" },
  ]) {
    assert.equal(registrationCutoffDate(other), null);
    assert.equal(challengeEntryCutoff(other).toISOString(), new Date(`${other.startDate}T00:00:00+02:00`).toISOString());
    assert.throws(() => requireEntryOpen(other, new Date("2026-10-02T00:00:00Z")));
    assert.match(globalChallengeRules(other)[0], /start date/);
  }
  assert.equal(challengeInput.safeParse({ ...draft, registrationCutoffDate: "2026-10-07" }).success, false);
  assert.equal(challengePatch.safeParse({ registrationCutoffDate: "2026-10-07" }).success, false);
  assert.match(globalChallengeRules(october)[0], /through 6 October/);
  assert.match(globalChallengeRules(october)[2], /before entry/);
});
test("late entrant earns prior-to-entry eligible days; registered zero scorers remain in average denominator", () => {
  const results = scoreChallenge([entry("late", "team"), entry("zero", "team")], [
    version("before-entry", "late", 180, "2026-10-01", "2026-10-01T10:00:00Z"),
    version("after-entry", "late", 20, "2026-10-07", "2026-10-07T10:00:00Z"),
  ], draft.startDate, draft.endDate, after);
  assert.equal(results.individuals[0].calories, 200);
  assert.equal(results.teams[0].memberCount, 2);
  assert.equal(results.teams[0].averageCalories, 100);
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

test("prize threshold applies only to October campaign; unique entrants with positive eligible workouts count", () => {
  assert.equal(registrationCutoffDate(october) !== null, true);
  assert.equal(registrationCutoffDate(published), null);
  const entrants = Array.from({ length: 21 }, (_, i) => entry(`u${i}`));
  const workouts = entrants.map((e, i) => ({ ...version(`w${i}`, e.userId, 10), source: "apple_health" }));
  const count = (v: typeof workouts) => prizeEligibility(entrants, v, new Set(), draft.startDate, draft.endDate, after);
  assert.deepEqual(count(workouts.slice(0, 19)), { requiredMembers: 0, qualifyingMembers: 19, eligible: true });
  for (const n of [0, 1, 19, 20]) assert.doesNotThrow(() => requirePrizeEligibility(count(workouts.slice(0, n))));
  assert.deepEqual(count(workouts.slice(0, 20)), { requiredMembers: 0, qualifyingMembers: 20, eligible: true });
  assert.equal(count(workouts).qualifyingMembers, 21);
  assert.equal(count([...workouts.slice(0, 19), version("repeat", "u0", 50), version("outsider", "not-entered", 100)]).qualifyingMembers, 19);
});

test("manual/unknown historical provenance requires exact-version approval; rejection and edits revoke count but never scoring", () => {
  const entrants = [entry("manual"), entry("device")];
  const old = { ...version("x", "manual", 100), source: "manual", attachmentUrl: null };
  const newVersion = { ...version("x", "manual", 120, "2026-10-01", "2026-10-02T12:00:00Z"), source: null };
  const automatic = { ...version("y", "device", 20), source: "garmin_connect" };
  const approved = new Set([`x|${old.effectiveAt.toISOString()}`]);
  const count = (rows: ScoreVersion[], approvals = approved) =>
    prizeEligibility(entrants, rows, approvals, draft.startDate, draft.endDate, after).qualifyingMembers;
  assert.equal(count([old, automatic]), 2);
  assert.equal(count([old, automatic], new Set()), 1);
  assert.equal(count([old, newVersion, automatic]), 1);
  assert.equal(scoreChallenge(entrants, [old, newVersion, automatic], draft.startDate, draft.endDate, after).individuals[0].calories, 120);
  assert.equal(count([old, newVersion, automatic], new Set([...approved, `x|${newVersion.effectiveAt.toISOString()}`])), 2);
  assert.equal(eligibleVersions([old, newVersion], draft.startDate, draft.endDate, after)[0].source, null);
});

test("eligibility respects inclusive challenge dates, SAST today, and exclusive submission cutoff", () => {
  const e = [entry("a")];
  const count = (v: ScoreVersion[], now = after) => prizeEligibility(e, v, new Set(), draft.startDate, draft.endDate, now).qualifyingMembers;
  assert.equal(count([{ ...version("start", "a", 1, draft.startDate, "2026-09-30T22:00:00Z"), source: "garmin_connect" }]), 1);
  assert.equal(count([{ ...version("end", "a", 1, draft.endDate, "2026-10-14T21:59:59Z"), source: "garmin_connect" }]), 1);
  for (const [date, time] of [["2026-09-30", "2026-09-30T12:00:00Z"], ["2026-10-15", "2026-10-14T20:00:00Z"], ["2026-10-14", "2026-10-14T22:00:00Z"]]) {
    assert.equal(count([{ ...version("bad", "a", 5, date, time), source: "garmin_connect" }]), 0);
  }
  assert.equal(count([{ ...version("future", "a", 1, "2026-10-02", "2026-10-01T21:00:00Z"), source: "garmin_connect" }], new Date("2026-10-01T21:00:00Z")), 0);
  assert.equal(count([{ ...version("zero", "a", 0), source: "garmin_connect" }]), 0);
});

test("review input enforces boolean and version identity", () => {
  const valid = { activityId: "a", effectiveAt: "2026-10-01T12:00:00.000Z", approved: false };
  assert.equal(activityReviewInput.safeParse(valid).success, true);
  assert.equal(activityReviewInput.safeParse({ ...valid, approved: "true" }).success, false);
  assert.equal(activityReviewInput.safeParse({ ...valid, effectiveAt: "yesterday" }).success, false);
  assert.equal(activityReviewInput.safeParse({ ...valid, userId: "other" }).success, false);
  assert.equal(needsActivityReview("unrecognized_source"), true);
  assert.equal(needsActivityReview(""), true);
});