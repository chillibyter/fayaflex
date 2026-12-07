import test from "node:test";
import assert from "node:assert/strict";
import { healthLocalDate } from "./health-date";

// Run with TZ=Africa/Johannesburg (UTC+2) — see the npx command in the test runner.
test("keeps plain dates unchanged", () => {
  assert.equal(healthLocalDate("2026-12-06"), "2026-12-06");
});
test("UTC-midnight day buckets stay on their own day", () => {
  assert.equal(healthLocalDate("2026-12-06T00:00:00Z"), "2026-12-06");
  assert.equal(healthLocalDate("2026-12-06T00:00:00.000Z"), "2026-12-06");
});
test("local-midnight day buckets stay on their own day", () => {
  assert.equal(healthLocalDate("2026-12-05T22:00:00Z"), "2026-12-06");
});
test("an evening workout stays on the day it happened, not the next day", () => {
  // 19:30 SAST on 6 Dec. The old +12h shift filed this under 7 Dec.
  assert.equal(healthLocalDate("2026-12-06T17:30:00Z"), "2026-12-06");
  assert.equal(healthLocalDate("2026-12-06T13:05:00Z"), "2026-12-06");
});
test("a late-night record after local midnight goes to the new local day", () => {
  assert.equal(healthLocalDate("2026-12-06T22:30:00Z"), "2026-12-07");
});
