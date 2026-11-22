import { test } from "node:test";
import assert from "node:assert/strict";
import { challengeWindow, heroCountdown, heroPhase, heroSnapshot, selectHeroChallenge } from "../lib/challenge-hero";
import { challenge, details, HERO_NOW, HERO_USER } from "./challenge-hero.data";

test("selection is deterministic, excludes private/cancelled, prioritizes active then upcoming then latest past", () => {
  const active = challenge();
  const tied = challenge({ id: "z-tied" });
  const upcoming = challenge({ id: "upcoming", startDate: "2026-11-01", endDate: "2026-11-07", phase: "upcoming" });
  const past = challenge({ id: "past", startDate: "2026-09-01", endDate: "2026-09-07", phase: "ended" });
  const finalized = challenge({ id: "final", startDate: "2026-09-10", endDate: "2026-09-17", status: "finalized", phase: "finalized" });
  const excluded = [challenge({ status: "draft" }), challenge({ status: "cancelled" })];
  const input = [...excluded, finalized, past, upcoming, tied, active];
  assert.equal(selectHeroChallenge(input, HERO_NOW)?.id, active.id);
  assert.equal(selectHeroChallenge([...input].reverse(), HERO_NOW)?.id, active.id);
  assert.equal(selectHeroChallenge([past, upcoming, finalized], HERO_NOW)?.id, "upcoming");
  assert.equal(selectHeroChallenge([past, finalized], HERO_NOW)?.id, "final");
  assert.equal(selectHeroChallenge(excluded, HERO_NOW), null);
  assert.equal(selectHeroChallenge([challenge({ startDate: "invalid" })], HERO_NOW), null);
  assert.equal(input.at(-1), active);
});

test("SAST inclusive end and exact start override stale server phases without a negative clock", () => {
  const row = challenge({ phase: "upcoming" });
  const { start, end } = challengeWindow(row);
  assert.equal(new Date(end).toISOString(), "2026-10-14T22:00:00.000Z");
  assert.equal(heroPhase(row, start - 1), "upcoming");
  assert.deepEqual(heroCountdown(row, start - 1), { label: "Starts in", value: "1m" });
  assert.equal(heroPhase(row, start), "active");
  assert.equal(heroPhase(row, end - 1), "active");
  assert.equal(heroCountdown(row, end - 1).value, "1m");
  assert.equal(heroPhase(row, end), "ended");
  assert.equal(heroCountdown(row, end).value, "Awaiting results");
  assert.equal(heroCountdown(row, HERO_NOW).value, "7d 14h");
});

test("individual rank is not team rank; only registered team identity can resolve", () => {
  assert.equal(heroSnapshot(details(), HERO_USER, HERO_NOW).rank, "#6");
  assert.equal(heroSnapshot(details(), HERO_USER, HERO_NOW).team, "Sea Point Striders");
  assert.equal(heroSnapshot(details({ entry: null }), HERO_USER, HERO_NOW).rank, "Not entered");
  assert.equal(heroSnapshot(details({ entry: { userId: HERO_USER, teamId: null } }), HERO_USER, HERO_NOW).team, "Solo entry");
  assert.equal(heroSnapshot(details({ individuals: [], teams: [] }), HERO_USER, HERO_NOW).rank, "Unavailable");
  assert.equal(heroSnapshot(details({ teams: [] }), HERO_USER, HERO_NOW).team, "Unavailable");
  for (const rank of [0, -1, 1.2, NaN, Infinity]) {
    assert.equal(heroSnapshot(details({ individuals: [{ userId: HERO_USER, name: "Lebo", calories: 12, rank }] }), HERO_USER, HERO_NOW).rank, "Unavailable");
  }
  assert.equal(heroSnapshot(details(), "other-member", HERO_NOW).team, "Unavailable");
});

test("finalized reads frozen arrays only, including when absent or missing the individual's row", () => {
  const final = challenge({ status: "finalized", phase: "finalized" });
  const missing = heroSnapshot(details({ challenge: final }), HERO_USER, HERO_NOW);
  assert.equal(missing.rank, "Unavailable");
  assert.equal(missing.team, "Unavailable");
  assert.match(missing.explanation, /No live standings/);
  final.results = {
    individuals: [{ userId: HERO_USER, name: "Lebo", calories: 1771, rank: 8 }],
    teams: [{ teamId: "registered-team", name: "Frozen team name", memberCount: 4, calories: 7000, averageCalories: 1750, rank: 4 }],
    entriesCount: 17, finalizedAt: "2026-10-16T09:00:00Z",
    individualPrize: { winnerIds: [], prizeCents: 35000, shareCents: 0, remainderCents: 35000 },
    teamPrize: { winnerIds: [], prizeCents: 120000, shareCents: 0, remainderCents: 120000 },
  };
  assert.equal(heroSnapshot(details({ challenge: final }), HERO_USER, HERO_NOW).rank, "#8");
  assert.equal(heroSnapshot(details({ challenge: final }), HERO_USER, HERO_NOW).team, "Frozen team name");
  final.results.individuals = [];
  assert.equal(heroSnapshot(details({ challenge: final }), HERO_USER, HERO_NOW).rank, "Unavailable");
});
