import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NotificationType } from "@capacitor/haptics";
import { observeSyncCelebrations, syncSuccessHaptic } from "./sync-celebration";
import { beginSyncStatus, clearSyncStatus, type SyncObservation } from "./sync-status";

const a = "celebration-fixture-a";
const b = "celebration-fixture-b";
const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach(cleanup => cleanup());
  clearSyncStatus(a);
  clearSyncStatus(b);
});
function watch(id = a, foreground = () => true, time = () => 1000) {
  const results: SyncObservation[] = [];
  cleanups.push(observeSyncCelebrations(id, result => results.push(result), foreground, time));
  return results;
}

test("only acknowledged success celebrates once; first terminal result wins", () => {
  const results = watch();
  for (const outcome of ["no_new_data", "failed", "interrupted"] as const) {
    const finish = beginSyncStatus(a, "apple_health", 900);
    finish(outcome, 1000);
    finish("data_synced", 1000);
  }
  assert.equal(results.length, 0);
  const finish = beginSyncStatus(a, "garmin_connect", 900);
  finish("data_synced", 1000);
  finish("data_synced", 1000);
  beginSyncStatus(b, "android_health", 900)("failed", 1000);
  assert.deepEqual(results.map(item => item.provider), ["garmin_connect"]);
});

test("stale success, pre-mount pending attempts and remounts establish silent baselines", () => {
  beginSyncStatus(a, "apple_health", 900)("data_synced", 1000);
  const oldFinish = beginSyncStatus(a, "android_health", 900);
  const results = watch();
  oldFinish("data_synced", 1000);
  assert.equal(results.length, 0);
  beginSyncStatus(a, "apple_health", 900)("data_synced", 1000);
  assert.equal(results.length, 1);
  cleanups.splice(0).forEach(cleanup => cleanup());
  const remounted = watch();
  beginSyncStatus(b, "apple_health", 900)("data_synced", 1000);
  assert.equal(remounted.length, 0);
});

test("background completion is consumed without replay or cross-account leakage", () => {
  let active = false;
  const results = watch(a, () => active);
  const other = watch(b);
  const late = beginSyncStatus(a, "apple_health", 900);
  late("data_synced", 1000);
  active = true;
  beginSyncStatus(b, "android_health", 900)("no_new_data", 1000);
  assert.equal(results.length, 0);
  assert.equal(other.length, 0);
  const cancelled = beginSyncStatus(a, "apple_health", 900);
  clearSyncStatus(a);
  cancelled("data_synced", 1000);
  assert.equal(results.length, 0);
  beginSyncStatus(b, "garmin_connect", 900)("data_synced", 1000);
  assert.equal(other.length, 1);
  assert.equal(results.length, 0);
});

test("expired attempts, old/future/malformed terminal timestamps and superseded attempts stay silent", () => {
  const results = watch(a, () => true, () => 400_000);
  beginSyncStatus(a, "apple_health", 1)("data_synced", 400_000);
  beginSyncStatus(a, "apple_health", 399_000)("data_synced", 380_000);
  beginSyncStatus(a, "apple_health", 399_000)("data_synced", 400_001);
  beginSyncStatus(a, "apple_health", 399_000)("data_synced", NaN);
  const late = beginSyncStatus(a, "apple_health", 399_000);
  const current = beginSyncStatus(a, "apple_health", 399_000);
  late("data_synced", 400_000);
  assert.equal(results.length, 0);
  current("data_synced", 400_000);
  assert.equal(results.length, 1);
});

test("native haptic uses Success notification only when supported and tolerates rejection", async () => {
  const calls: unknown[] = [];
  const haptics = { notification: async (options?: unknown) => { calls.push(options); } };
  for (const [native, supported] of [[false, true], [true, false], [true, true]]) {
    await syncSuccessHaptic({
      isNativePlatform: () => native,
      isPluginAvailable: name => { assert.equal(name, "Haptics"); return supported; },
    }, haptics);
  }
  assert.deepEqual(calls, [{ type: NotificationType.Success }]);
  await assert.doesNotReject(syncSuccessHaptic({
    isNativePlatform: () => true, isPluginAvailable: () => true,
  }, { notification: async () => { throw new Error("unavailable"); } }));
});

test("automatic full/today and manual Garmin/native/connect retain confirmed-outcome pathways", () => {
  const auto = readFileSync(new URL("../hooks/use-auto-health-sync.ts", import.meta.url), "utf8");
  const manual = readFileSync(new URL("../components/HealthDevices.tsx", import.meta.url), "utf8");
  assert.equal((auto.match(/finishStatus = beginSyncStatus\(user.id, provider\)/g) ?? []).length, 2);
  assert.equal((auto.match(/const outcome = await readHealthSyncOutcome\(syncResponse\);\s*finishStatus\(outcome\)/g) ?? []).length, 2);
  assert.equal((manual.match(/onMutate: \(\) => beginSyncStatus/g) ?? []).length, 3);
  assert.equal((manual.match(/finishStatus\?\.\(outcome\)/g) ?? []).length, 3);
  assert.doesNotMatch(manual, /title: '(Synced!|Connected!)'/);
});
