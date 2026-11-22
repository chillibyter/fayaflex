import { test } from "node:test";
import assert from "node:assert/strict";
import { PULSE_EVENTS, cleanPulseProperties, pulseFromExistingEvent, safePulseEnvelope } from "./pulse-events";

test("all ten event names are defined, unique, and accepted", () => {
  assert.equal(PULSE_EVENTS.length, 10);
  assert.equal(new Set(PULSE_EVENTS).size, 10);
  for (const event of PULSE_EVENTS) assert.ok(safePulseEnvelope(event, {}, "production"));
  assert.equal(safePulseEnvelope("$autocapture", {}, "production"), null);
});

test("the ten families map confirmed categorical outcomes without private values", () => {
  const cases = [
    ["auth_completed", { method: "password", intent: "signup" }, "signup"],
    ["health_connected", { provider: "apple_health" }, "health_connect"],
    ["activity_logged", { source: "manual" }, "activity_logged"],
    ["post_created", { location: "team_feed" }, "post_created"],
    ["reaction_added", { reaction: "fire" }, "reaction_added"],
    ["health_sync_completed", { provider: "android_health" }, "sync_success"],
    ["health_sync_failed", { reason: "upload_failed" }, "sync_fail"],
    ["challenge_created", { role: "owner" }, "challenge_created"],
    ["global_challenge_entry_succeeded", { entry_type: "individual" }, "challenge_joined"],
    ["stake_set", { location: "stake" }, "stake_set"],
  ] as const;
  for (const [name, properties, expected] of cases) {
    const mapped = pulseFromExistingEvent(name, { ...properties, email: "private@example.test", calories: 999, teamId: "private-id" });
    assert.equal(mapped?.event, expected);
    const envelope = safePulseEnvelope(mapped!.event, mapped!.properties, "production")!;
    assert.equal(envelope.environment, "production");
    for (const forbidden of ["email", "calories", "teamId"]) assert.equal(envelope[forbidden], undefined);
  }
  for (const event of ["auth_failed", "health_connect_started", "global_challenge_entry_started",
    "global_challenge_entry_failed", "post_failed", "reaction_removed", "stake_failed", "challenge_failed"]) {
    assert.equal(pulseFromExistingEvent(event), null);
  }
});

test("only approved categorical properties survive", () => {
  assert.deepEqual(cleanPulseProperties({
    source: "manual", provider: "apple_health", calories: 1000, email: "private@example.test",
    location: "/teams/private-id", reason: "raw server error", route: [[1, 2]],
    outcome: "data_synced", user_id: "private-member",
  }), { source: "manual", provider: "apple_health", outcome: "data_synced" });
});

test("SDK URL, identity and person properties cannot leak through the envelope", () => {
  const result = safePulseEnvelope("signup", {
    distinct_id: "anonymous-browser", $current_url: "https://example.test/?token=private",
    $referrer: "private", $set: { email: "private" }, $device_id: "device",
    name: "Private", $ip: "private", $geoip_disable: false,
    method: "password", $process_person_profile: true,
  }, "production");
  assert.deepEqual(result, {
    method: "password", schema_version: "pulse_v1", environment: "production",
    instrumentation_test: false, $process_person_profile: false, $geoip_disable: true,
    distinct_id: "anonymous-browser",
  });
});

test("test events are labelled only in development", () => {
  const data = { instrumentation_test: true, verification_run: "12345678-1234-1234-1234-123456789abc" };
  assert.equal(safePulseEnvelope("signup", data, "development")?.instrumentation_test, true);
  assert.equal(safePulseEnvelope("signup", data, "production")?.instrumentation_test, false);
  assert.equal(safePulseEnvelope("signup", data, "production")?.verification_run, undefined);
});

test("signup requires confirmed password signup, not login or social intent", () => {
  assert.equal(pulseFromExistingEvent("auth_started", { intent: "signup" }), null);
  assert.equal(pulseFromExistingEvent("auth_completed", { intent: "login", method: "password" }), null);
  assert.equal(pulseFromExistingEvent("auth_completed", { intent: "signup", method: "google" }), null);
  assert.equal(pulseFromExistingEvent("auth_completed", { intent: "signup", method: "password" })?.event, "signup");
});

test("sync retains no-data distinctions and only successful entry maps to joined", () => {
  assert.equal(pulseFromExistingEvent("health_sync_no_data")?.properties.outcome, "no_new_data");
  assert.equal(pulseFromExistingEvent("health_sync_completed")?.properties.outcome, "data_synced");
  assert.equal(pulseFromExistingEvent("health_sync_failed")?.event, "sync_fail");
  assert.equal(pulseFromExistingEvent("health_connect_started"), null);
  assert.equal(pulseFromExistingEvent("global_challenge_entry_succeeded")?.event, "challenge_joined");
  assert.equal(pulseFromExistingEvent("global_challenge_entry_withdrawal_succeeded"), null);
});
