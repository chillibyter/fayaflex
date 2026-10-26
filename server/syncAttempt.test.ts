import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { acknowledgedSyncOutcome, observeSyncAttempt } from "./syncAttempt";

test("HTTP acknowledgement never claims source accuracy", () => {
  assert.equal(acknowledgedSyncOutcome(200, { synced: 1 }), "acknowledged");
  assert.equal(acknowledgedSyncOutcome(200, { synced: 0, feedPosted: 1 }), "acknowledged");
  assert.equal(acknowledgedSyncOutcome(200, { synced: 0 }), "no_new_data");
  assert.equal(acknowledgedSyncOutcome(500, {}), "failed");
  for (const body of [null, {}, { synced: "1" }, { synced: -1 }, { synced: 0, feedPosted: -1 }]) {
    assert.equal(acknowledgedSyncOutcome(200, body), "invalid_response");
  }
});

test("finish plus close records only one terminal and never body values", () => {
  const records: any[] = [];
  const log = console.info;
  console.info = (value: string) => records.push(JSON.parse(value));
  try {
    const response = Object.assign(new EventEmitter(), {
      statusCode: 200, writableFinished: true, setHeader() {}, json(_body: unknown) { return this; },
    });
    observeSyncAttempt({ method: "POST", path: "/api/devices/sync" } as any, response as any, () => {});
    response.json({ synced: 2, privateHealthValue: 1234567 });
    response.emit("finish"); response.emit("close");
    assert.equal(records.length, 2);
    assert.equal(records[0].attemptId, records[1].attemptId);
    assert.equal(records[1].outcome, "acknowledged");
    assert.ok(!JSON.stringify(records).includes("1234567"));
  } finally { console.info = log; }
});

test("disconnect is one terminal even if finish arrives later", () => {
  const records: any[] = []; const log = console.info;
  console.info = (v: string) => records.push(JSON.parse(v));
  try {
    const response = Object.assign(new EventEmitter(), {
      statusCode: 200, writableFinished: false, setHeader() {}, json() { return this; },
    });
    observeSyncAttempt({ method: "POST", path: "/api/garmin/sync" } as any, response as any, () => {});
    response.emit("close"); response.emit("finish");
    assert.equal(records.length, 2);
    assert.equal(records[1].outcome, "disconnected");
  } finally { console.info = log; }
});
