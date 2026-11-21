import { test } from "node:test";
import assert from "node:assert/strict";
import { PULSE_EVENTS, cleanPulseProperties, pulseFromExistingEvent, safePulseEnvelope } from "./pulse-events";

test("all ten event names are defined, unique, and accepted", () => {
  assert.equal(PULSE_EVENTS.length, 10);
  assert.equal(new Set(PULSE_EVENTS).size, 10);
  for (const event of PULSE_EVENTS) assert.ok(safePulseEnvelope(event, {}, "production"));
  assert.equal(safePulseEnvelope("$autocapture", {}, "production"), null);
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
