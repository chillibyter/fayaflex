import test from "node:test";
import assert from "node:assert/strict";
import { decemberTeamWinners, requireDecemberVerification } from "./decemberChallengePrizes";
import { globalChallengeRules, scoreChallenge, splitPrize, type ScoreEntry } from "./globalChallengeLogic";
import { DECEMBER_CHALLENGE_ID, DECEMBER_END_DATE, DECEMBER_START_DATE, isDecemberChallenge } from "../shared/decemberChallenge";

const entries: ScoreEntry[] = [
  ["solo", "one"], ["a", "two"], ["b", "two"], ["zero", "two"], ["c", "three"], ["d", "three"],
].map(([userId, teamId]) => ({ userId, teamId, userName: userId, teamName: teamId }));
const versions = (counts: number[]) => entries.map((e, i) => ({
  activityId: e.userId, userId: e.userId, date: "2026-12-16", calories: counts[i],
  effectiveAt: new Date("2026-12-16T12:00:00Z"), source: "apple_health",
}));

test("December prize skips a high-scoring one-person team and preserves zero denominator", () => {
  const scores = scoreChallenge(entries, versions([1000, 100, 200, 0, 50, 50]), "2026-12-15", "2027-01-02", new Date("2027-01-03"));
  assert.equal(scores.teams.find(t => t.teamId === "two")?.averageCalories, 100);
  assert.deepEqual(decemberTeamWinners(entries, scores), ["two"]);
  assert.equal(scores.individuals[0].userId, "solo"); // individual eligibility unchanged
});

test("ties split team prizes; duplicate entrants cannot satisfy the minimum", () => {
  const scores = scoreChallenge(entries, versions([1000, 150, 150, 0, 100, 100]), "2026-12-15", "2027-01-02", new Date("2027-01-03"));
  assert.deepEqual(decemberTeamWinners(entries, scores).sort(), ["three", "two"]);
  assert.equal(splitPrize(decemberTeamWinners(entries, scores), 200000).shareCents, 100000);
  assert.deepEqual(decemberTeamWinners([entries[0], entries[0]], scores), []);
});

test("no eligible teams yields no team winner, while dual individual/team wins remain possible", () => {
  const none = scoreChallenge(entries, versions([1000, 100, 0, 0, 0, 0]), "2026-12-15", "2027-01-02", new Date("2027-01-03"));
  assert.deepEqual(decemberTeamWinners(entries, none), []);
  const dual = scoreChallenge(entries, versions([1, 500, 200, 0, 5, 5]), "2026-12-15", "2027-01-02", new Date("2027-01-03"));
  assert.equal(dual.individuals[0].userId, "a");
  assert.deepEqual(decemberTeamWinners(entries, dual), ["two"]);
});

test("verification requires explicit true and rules are scoped to the confirmed December challenge", () => {
  for (const body of [undefined, null, {}, { healthSourcesVerified: false }, { healthSourcesVerified: "true" }])
    assert.throws(() => requireDecemberVerification(body));
  assert.doesNotThrow(() => requireDecemberVerification({ healthSourcesVerified: true }));
  const december = { id: DECEMBER_CHALLENGE_ID, startDate: "2026-12-15", endDate: "2027-01-02" };
  assert.ok(isDecemberChallenge(december));
  assert.match(globalChallengeRules(december).join(" "), /at least two participating/);
  assert.match(globalChallengeRules(december).join(" "), /14 calendar days/);
  assert.doesNotMatch(globalChallengeRules({ ...december, id: "another-challenge" }).join(" "), /at least two participating/);
});

test("December window spans the new year: 15 Dec to 2 Jan count, days outside do not", () => {
  const day = (userId: string, date: string, calories: number) => ({ activityId: `${userId}-${date}`, userId, date, calories,
    effectiveAt: new Date(`${date}T12:00:00Z`), source: "apple_health" });
  const scores = scoreChallenge(entries, [
    day("a", "2026-12-14", 900), day("a", "2026-12-15", 100), day("a", "2027-01-02", 200), day("a", "2027-01-03", 900),
  ], DECEMBER_START_DATE, DECEMBER_END_DATE, new Date("2027-01-04"));
  assert.equal(scores.individuals.find(v => v.userId === "a")!.calories, 300);
});
