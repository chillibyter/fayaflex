import test from "node:test";
import assert from "node:assert/strict";
import { beginSyncStatus, clearSyncStatus, getSyncStatus, subscribeSyncStatus, syncStatusView } from "./sync-status";

const devices = [{ provider: "apple_health" as const, isConnected: true }];
const now = 1_800_000_000_000;
test("connected source alone never proves a sync, regardless of timestamp", () => {
  assert.equal(syncStatusView(devices, {}, now).label, "Review sync status");
  assert.equal(syncStatusView([], {}, now).label, "Connect health data");
});
test("reports pending, confirmed, no-new-data and failed outcomes distinctly", () => {
  clearSyncStatus("one");
  let finish = beginSyncStatus("one", "apple_health", now);
  assert.match(syncStatusView(devices, getSyncStatus("one"), now).label, /Syncing/);
  finish("data_synced", now);
  assert.match(syncStatusView(devices, getSyncStatus("one"), now).label, /sync confirmed/);
  assert.match(syncStatusView(devices, getSyncStatus("one"), now).detail, /does not verify/);
  finish = beginSyncStatus("one", "apple_health", now);
  finish("no_new_data", now);
  assert.match(syncStatusView(devices, getSyncStatus("one"), now).label, /no new data/);
  finish = beginSyncStatus("one", "apple_health", now);
  finish("failed", now);
  assert.match(syncStatusView(devices, getSyncStatus("one"), now).label, /needs attention/);
  clearSyncStatus("one");
});
test("a terminal result is not replaced by finally cleanup or a late older response", () => {
  const old = beginSyncStatus("two", "apple_health", now);
  const latest = beginSyncStatus("two", "apple_health", now + 1);
  latest("failed", now + 2);
  old("data_synced", now + 3);
  latest("interrupted", now + 4);
  assert.equal(getSyncStatus("two").apple_health?.state, "failed");
  clearSyncStatus("two");
});
test("account cleanup prevents late results from restoring another user's status", () => {
  const finish = beginSyncStatus("old-account", "apple_health", now);
  clearSyncStatus("old-account");
  finish("data_synced", now);
  assert.deepEqual(getSyncStatus("old-account"), {});
  assert.deepEqual(getSyncStatus("new-account"), {});
});
test("one provider's success cannot hide another connected provider's failure", () => {
  beginSyncStatus("mixed", "apple_health", now)("failed", now);
  beginSyncStatus("mixed", "garmin_connect", now + 1)("data_synced", now + 1);
  assert.match(syncStatusView([...devices, { provider: "garmin_connect", isConnected: true }],
    getSyncStatus("mixed"), now + 1).label, /Apple Health needs attention/);
  assert.match(syncStatusView([{ provider: "garmin_connect", isConnected: true }],
    getSyncStatus("mixed"), now + 1).label, /Garmin Connect sync confirmed/);
  clearSyncStatus("mixed");
});
test("interrupted or expired attempts do not leave a permanent syncing indicator", () => {
  const finish = beginSyncStatus("hung", "apple_health", now);
  assert.equal(syncStatusView(devices, getSyncStatus("hung"), now + 300_000).label, "Review sync status");
  finish("interrupted", now);
  assert.equal(syncStatusView(devices, getSyncStatus("hung"), now).label, "Review sync status");
  clearSyncStatus("hung");
});
test("invalid providers/accounts and future-dated observations do not claim success", () => {
  beginSyncStatus(undefined, "apple_health", now)("data_synced");
  beginSyncStatus("invalid", "unknown", now)("data_synced");
  assert.deepEqual(getSyncStatus("invalid"), {});
  beginSyncStatus("future", "apple_health", now + 1000)("data_synced", now + 1000);
  assert.equal(syncStatusView(devices, getSyncStatus("future"), now).label, "Review sync status");
  clearSyncStatus("future");
});
test("subscriptions notify without transporting health measurements or account IDs", () => {
  let calls = 0;
  const unsubscribe = subscribeSyncStatus(() => calls++);
  const finish = beginSyncStatus("sub", "apple_health", now);
  finish("no_new_data", now);
  assert.equal(calls, 2);
  assert.deepEqual(Object.keys(getSyncStatus("sub").apple_health!).sort(), ["at", "attempt", "provider", "state"]);
  unsubscribe(); clearSyncStatus("sub");
  assert.equal(calls, 2);
});
