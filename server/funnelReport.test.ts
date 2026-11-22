import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFunnelReport, completedWeeks, funnelHandler, syncQuery, funnelDatabaseQuery } from "./funnelReport";
import { PgDialect } from "drizzle-orm/pg-core";
const now = new Date("2026-11-22T12:00:00Z");
const rows = [
  { period: "current", eligible: 10, activated: 4, active: 25, entrants: 3 },
  { period: "previous", eligible: 8, activated: 2, active: 20, entrants: 0 },
];
test("complete SAST weeks exclude current week across Sunday/Monday and year rollover", () => {
  const w = completedWeeks(now);
  assert.deepEqual(w.current, { from: "2026-11-08T22:00:00.000Z", to: "2026-11-15T22:00:00.000Z" });
  assert.deepEqual(completedWeeks(new Date("2026-11-22T21:59:59Z")), w);
  assert.equal(completedWeeks(new Date("2026-11-22T22:00:00Z")).current.to, "2026-11-22T22:00:00.000Z");
  assert.equal(completedWeeks(new Date("2026-01-01T00:00:00Z")).current.to, "2025-12-28T22:00:00.000Z");
});
test("five metrics preserve true zero, percentages, estimates and unavailable team data", () => {
  const r = buildFunnelReport(now, rows, [["current", 6, 2, 2], ["previous", 0, 0, 0]]);
  assert.equal(r.metrics.length, 5);
  assert.equal(r.metrics[0].current.value, 40);
  assert.equal(r.metrics[0].status, "estimate");
  assert.equal(r.metrics[1].current.value, null);
  assert.equal(r.metrics[3].current.value, 80);
  assert.equal(r.metrics[3].current.noNewData, 2);
  assert.equal(r.metrics[3].previous.value, null);
  assert.equal(r.metrics[4].previous.value, 0);
});
test("invalid or missing sources never become zeros and sources fail independently", () => {
  const r = buildFunnelReport(now, rows, null);
  assert.equal(r.metrics[2].current.value, 25);
  assert.equal(r.metrics[3].status, "unavailable");
  for (const bad of [null, [], [{ ...rows[0], eligible: -1 }, rows[1]], [{ ...rows[0], activated: 20 }, rows[1]], [rows[0], rows[0]]]) {
    const report = buildFunnelReport(now, bad, []);
    assert.equal(report.metrics[0].current.value, null);
    assert.equal(report.metrics[2].status, "unavailable");
    assert.equal(report.metrics[3].current.denominator, 0);
  }
  assert.equal(buildFunnelReport(now, rows, [["current", "1", 0, 0]]).metrics[3].status, "unavailable");
});
test("empty eligible cohort has no fabricated activation rate", () => {
  assert.equal(buildFunnelReport(now, rows.map(r => ({ ...r, eligible: 0, activated: 0 })), []).metrics[0].current.value, null);
});
test("SQL uses bound values and complete-week filters; analytics excludes test events", () => {
  const query = new PgDialect().sqlToQuery(funnelDatabaseQuery("private-owner", now));
  assert.ok(query.params.includes("private-owner"));
  assert.ok(!query.sql.includes("private-owner"));
  assert.match(query.sql, /is_platform_owner IS NOT TRUE/);
  assert.match(query.sql, /AT TIME ZONE 'Africa\/Johannesburg'/);
  assert.match(syncQuery(now), /instrumentation_test=false/);
  assert.match(syncQuery(now), /environment='production'/);
});
test("authorization precedes loading and denies missing/revoked owners", async () => {
  let loads = 0;
  let owner = false;
  const handler = funnelHandler(async () => owner, async () => { loads++; return buildFunnelReport(now, rows, []); });
  const run = async (user?: object) => {
    let status = 200; let body: unknown; const headers: Record<string, string> = {};
    const res = { setHeader(k: string, v: string) { headers[k] = v; }, status(s: number) { status = s; return this; }, json(b: unknown) { body = b; return this; } };
    await handler({ user } as any, res as any);
    return { status, body, headers };
  };
  assert.equal((await run()).status, 401);
  assert.equal((await run({ id: "member" })).status, 403);
  assert.equal(loads, 0);
  owner = true;
  assert.equal((await run({ id: "owner" })).status, 200);
  owner = false;
  assert.equal((await run({ id: "owner" })).status, 403);
  assert.equal(loads, 1);
});
