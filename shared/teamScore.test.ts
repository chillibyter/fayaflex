import test from "node:test";
import assert from "node:assert/strict";
import { computeTeamScore } from "./teamScore";

test("averages over active members only", () => {
  const r = computeTeamScore([
    { userId: "a", date: "2026-12-01", calories: 600 },
    { userId: "b", date: "2026-12-01", calories: 200 },
    { userId: "c", date: "2026-12-01", calories: 0 },
  ], 2);
  assert.equal(r.activeMemberCount, 2);
  assert.equal(r.totalCalories, 800);
  assert.equal(r.score, 200);
});

test("takes the max per user per day and ignores non-members", () => {
  const r = computeTeamScore([
    { userId: "a", date: "2026-12-01", calories: 300 },
    { userId: "a", date: "2026-12-01", calories: 500 },
    { userId: "x", date: "2026-12-01", calories: 9000 },
  ], 1, new Set(["a", "b"]));
  assert.deepEqual(r, { totalCalories: 500, activeMemberCount: 1, score: 500 });
});

test("a team with no logged calories has no active members and no score", () => {
  const r = computeTeamScore([{ userId: "a", date: "2026-12-01", calories: 0 }], 5);
  assert.deepEqual(r, { totalCalories: 0, activeMemberCount: 0, score: 0 });
});
