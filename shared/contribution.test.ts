import test from "node:test";
import assert from "node:assert/strict";
import { aggregateMonthlyContribution, contributionPercent, challengeTeamContribution, stakeTeamContribution } from "./contribution";
import type { GlobalChallengeDetails } from "./globalChallenge";

test("percentages use additive totals and reject missing or inconsistent data", () => {
  assert.equal(contributionPercent(1000, 500), 50);
  assert.equal(contributionPercent(0, 0), 0);
  assert.equal(contributionPercent(1000, 0), 0);
  assert.equal(contributionPercent(1000, 1000), 100);
  for (const [total, own] of [[0, 1], [100, 500], [-1, 0], [5, -1],
    [NaN, 0], [Infinity, 0], [10, NaN], [10, undefined], [undefined, 0], ["10", 1]]) {
    assert.equal(contributionPercent(total, own), null);
  }
});

test("monthly totals and personal shares use matching source-deduplicated days", () => {
  const result = aggregateMonthlyContribution([
    { userId: "me", date: "2026-11-01", calories: 300, steps: 2000, workoutType: "running" },
    { userId: "me", date: "2026-11-01", calories: 500, steps: 1000, workoutType: "running" },
    { userId: "other", date: "2026-11-01", calories: 500, steps: 3000, workoutType: "cycling" },
    { userId: "me", date: "2026-11-02", calories: 0, steps: 0, workoutType: null },
    { userId: "other", date: "2026-11-02", calories: 0, steps: 100, workoutType: null },
    { userId: "me", date: "2026-10-31", calories: 9999, steps: 9999, workoutType: "running" },
    { userId: "me", date: "2025-11-01", calories: 9999, steps: 9999, workoutType: "running" },
  ], "me", 2026, 11);
  assert.deepEqual(result, {
    period: "2026-11", calories: { total: 1000, you: 500 },
    steps: { total: 5100, you: 2000 }, workoutDays: { total: 2, you: 1 },
    activeDays: { total: 3, you: 1 },
  });
  assert.equal(contributionPercent(result.calories.total, result.calories.you), 50);
});

test("empty and no-activity members have genuine zero contributions", () => {
  const empty = aggregateMonthlyContribution([], "me", 2026, 1);
  assert.equal(empty.period, "2026-01");
  assert.deepEqual(empty.calories, { total: 0, you: 0 });
  const result = aggregateMonthlyContribution([
    { userId: "other", date: "2026-01-01", calories: 10 },
  ], "me", 2026, 1);
  assert.deepEqual(result.calories, { total: 10, you: 0 });
  assert.deepEqual(result.activeDays, { total: 1, you: 0 });
});

test("workout days count once per member, while active days also include steps-only days", () => {
  const result = aggregateMonthlyContribution([
    { userId: "me", date: "2026-11-01", calories: 0, workoutType: "running" },
    { userId: "me", date: "2026-11-01", calories: 0, workoutType: "cycling" },
    { userId: "me", date: "2026-11-02", calories: 0, steps: 20 },
  ], "me", 2026, 11);
  assert.deepEqual(result.workoutDays, { total: 1, you: 1 });
  assert.deepEqual(result.activeDays, { total: 2, you: 2 });
});

test("invalid periods and corrupt measurements fail instead of inventing shares", () => {
  assert.throws(() => aggregateMonthlyContribution([], "me", 2026, 13));
  assert.throws(() => aggregateMonthlyContribution([], "me", 2026, 0));
  assert.throws(() => aggregateMonthlyContribution([
    { userId: "me", date: "2026-11-01", calories: NaN },
  ], "me", 2026, 11));
});

function challengeFixture(): GlobalChallengeDetails {
  return {
    challenge: {
      id: "challenge", title: "Challenge", description: "", startDate: "2026-10-01",
      endDate: "2026-10-14", registrationCutoffDate: null, timezone: "Africa/Johannesburg",
      status: "published", phase: "active", teamPrizeCents: 0, individualPrizeCents: 0,
      createdBy: "owner", createdAt: "2026-09-01", finalizedAt: null,
    },
    entry: { userId: "me", teamId: "registered-team" },
    individuals: [{ userId: "me", name: "Member", calories: 500, rank: 1 }],
    teams: [{ teamId: "registered-team", name: "Team", memberCount: 10, calories: 1000, averageCalories: 100, rank: 1 }],
    entriesCount: 10, rules: [],
  };
}

test("challenge shares use eligible totals rather than average scores", () => {
  const detail = challengeFixture();
  const result = challengeTeamContribution(detail, "me", "registered-team")!;
  assert.deepEqual(result, { total: 1000, you: 500 });
  assert.equal(contributionPercent(result.total, result.you), 50);
});

test("final challenge shares use only frozen results, never live individuals", () => {
  const detail = challengeFixture();
  detail.challenge.phase = "finalized";
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
  const prize = { winnerIds: [], prizeCents: 0, shareCents: 0, remainderCents: 0 };
  detail.challenge.results = {
    teams: [{ ...detail.teams[0], calories: 2000, averageCalories: 200 }],
    individuals: [{ ...detail.individuals[0], calories: 1500 }],
    entriesCount: 10, teamPrize: prize, individualPrize: prize, finalizedAt: "2026-10-15",
  };
  const result = challengeTeamContribution(detail, "me", "registered-team")!;
  assert.deepEqual(result, { total: 2000, you: 1500 });
  assert.equal(contributionPercent(result.total, result.you), 75);
  detail.challenge.results.individuals = [];
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
});

test("challenge account, registration and team boundaries do not invent zero shares", () => {
  const detail = challengeFixture();
  assert.equal(challengeTeamContribution(detail, undefined, "registered-team"), null);
  assert.equal(challengeTeamContribution(detail, "different-account", "registered-team"), null);
  assert.equal(challengeTeamContribution(detail, "me", "current-but-not-registered-team"), null);
  detail.entry = { userId: "me", teamId: null };
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
  detail.entry = null;
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
});

test("challenge zero is preserved while absent or inconsistent scores are unavailable", () => {
  const detail = challengeFixture();
  detail.individuals[0].calories = 0;
  assert.deepEqual(challengeTeamContribution(detail, "me", "registered-team"), { total: 1000, you: 0 });
  detail.individuals[0].calories = 1001;
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
  detail.individuals = [];
  assert.equal(challengeTeamContribution(detail, "me", "registered-team"), null);
});

test("stake shares trust server period/metric scores and the recorded participant team", () => {
  const detail = {
    participants: [{ userId: "me", teamId: "joined-team", joinedAt: "2026-10-10" }],
    individualScores: [{ userId: "me", teamId: "joined-team", score: 3 }],
    teamTotals: { "joined-team": 8, opponent: 20 },
  };
  assert.deepEqual(stakeTeamContribution(detail, "me", "joined-team"), { total: 8, you: 3 });
  assert.equal(stakeTeamContribution(detail, "me", "opponent"), null);
  assert.equal(stakeTeamContribution(detail, "other-account", "joined-team"), null);
  detail.individualScores[0].score = 0;
  assert.deepEqual(stakeTeamContribution(detail, "me", "joined-team"), { total: 8, you: 0 });
  detail.individualScores[0].teamId = "opponent";
  assert.equal(stakeTeamContribution(detail, "me", "joined-team"), null);
});

test("missing stake totals or individual rows are unknown, not zero", () => {
  const detail = {
    participants: [{ userId: "me", teamId: "team" }],
    individualScores: [{ userId: "me", teamId: "team", score: 0 }],
    teamTotals: {} as Record<string, number>,
  };
  assert.equal(stakeTeamContribution(detail, "me", "team"), null);
  detail.teamTotals.team = 0;
  assert.deepEqual(stakeTeamContribution(detail, "me", "team"), { total: 0, you: 0 });
  detail.individualScores = [];
  assert.equal(stakeTeamContribution(detail, "me", "team"), null);
});
