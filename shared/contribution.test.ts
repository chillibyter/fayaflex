import test from "node:test";
import assert from "node:assert/strict";
import { aggregateMonthlyContribution, contributionPercent } from "./contribution";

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
