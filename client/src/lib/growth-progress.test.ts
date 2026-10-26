import { test } from "node:test";
import assert from "node:assert/strict";
import { activationProgressSchema, activationState, growthOverviewSchema, ProgressRequestError } from "./growth-progress";

test("health connections and team membership cannot complete activation alone", () => {
  for (const healthConnected of [false, true]) {
    for (const teamJoined of [false, true]) {
      const progress = { healthConnected, teamJoined, hasMeaningfulActivity: false, activeTeammates: 0 };
      const state = activationState(progress, true);
      assert.equal(state.activated, false);
      assert.equal(state.needsTeamParticipation, false);
      assert.equal(state.healthConnected, healthConnected);
      assert.equal(state.teamJoined, teamJoined);
    }
  }
});

test("only verified meaningful activity activates; no active teammate triggers the participation nudge", () => {
  const progress = { healthConnected: false, teamJoined: true, hasMeaningfulActivity: true, activeTeammates: 0 };
  assert.equal(activationState(progress, true).activated, true);
  assert.equal(activationState(progress, true).needsTeamParticipation, true);
  assert.equal(activationState({ ...progress, activeTeammates: 1 }, true).needsTeamParticipation, false);
  assert.deepEqual(activationState(progress, false), {
    activated: false, healthConnected: false, teamJoined: false, needsTeamParticipation: false,
  });
  assert.equal(activationState(undefined, true).activated, false);
});

test("activation contract rejects missing, coercible or invalid evidence", () => {
  const valid = { healthConnected: true, teamJoined: false, hasMeaningfulActivity: false, activeTeammates: 0 };
  assert.equal(activationProgressSchema.safeParse(valid).success, true);
  assert.equal(activationProgressSchema.safeParse({ ...valid, hasMeaningfulActivity: "true" }).success, false);
  assert.equal(activationProgressSchema.safeParse({ healthConnected: true, teamJoined: true }).success, false);
  assert.equal(activationProgressSchema.safeParse({ ...valid, activeTeammates: -1 }).success, false);
  assert.equal(activationProgressSchema.safeParse(null).success, false);
});

test("request errors retain authorization status but never the response body", () => {
  for (const status of [401, 403]) {
    const error = new ProgressRequestError(new Error(`${status}: private member data`));
    assert.equal(error.status, status);
    assert.equal(error.message.includes("private"), false);
    assert.equal(JSON.stringify(error).includes("private"), false);
  }
});

test("growth contract accepts true zero counts and rejects malformed responses", () => {
  const data = {
    asOf: "2026-03-02T08:30:00Z",
    timezone: "Africa/Johannesburg",
    overview: {
      accounts: 0, withActivity: 0, connected: 0, active7: 0, active30: 0,
      prior30: 0, returning30: 0, firstValue24h: 0, eligible24h: 0,
      teams: 0, soloTeams: 0, posts30: 0, likes30: 0, comments30: 0,
    },
    weekly: [], teamHealth: [], deliveries: [], limitations: [],
  };
  assert.equal(growthOverviewSchema.safeParse(data).success, true);
  assert.equal(growthOverviewSchema.safeParse({ ...data, asOf: "unknown" }).success, false);
  assert.equal(growthOverviewSchema.safeParse({ ...data, overview: {} }).success, false);
  assert.equal(growthOverviewSchema.safeParse({ ...data, timezone: "UTC" }).success, false);
  assert.equal(growthOverviewSchema.safeParse({ ...data, overview: { ...data.overview, active7: -1 } }).success, false);
});
