import test from "node:test";
import assert from "node:assert/strict";
import { activationQuery, activationReportHandler, parseActivationResult } from "./activationReport";
import { pulseFromExistingEvent, safePulseEnvelope } from "../client/src/lib/pulse-events";

const asOf = new Date("2026-11-21T12:00:00.000Z");
const response = (values: unknown[]) => ({
  columns: ["signups", "connected", "manual", "connected_manual"], results: [values],
});

test("cohort is mature, bounded and production-only with ordered health/manual events", () => {
  const sql = activationQuery(asOf);
  for (const part of ["2026-10-21T12:00:00.000Z", "2026-11-20T12:00:00.000Z",
    "properties.environment = 'production'", "properties.instrumentation_test = false",
    "properties.schema_version = 'pulse_v1'", "h >= signed AND h <= a",
    "a <= signed + INTERVAL 24 HOUR", "properties.source = 'manual'"]) {
    assert.ok(sql.includes(part), part);
  }
});

test("aggregate validation accepts genuine zeros but rejects partial or impossible responses", () => {
  assert.equal(parseActivationResult(response([0, 0, 0, 0]), asOf).counts.signups, 0);
  assert.equal(parseActivationResult(response([10, 5, 7, 3]), asOf).counts.connectedManual, 3);
  for (const body of [
    response([2, 3, 1, 1]), response([10, 1, 5, 2]),
    response([10, 5, -1, 0]), response(["10", 1, 1, 1]),
    { results: [] }, { ...response([1, 1, 1, 1]), hasMore: true },
    { ...response([1, 1, 1, 1]), error: "private upstream body" },
  ]) assert.throws(() => parseActivationResult(body, asOf));
});

function mockResponse() {
  return {
    code: 200, body: undefined as unknown, headers: {} as Record<string, string>,
    setHeader(key: string, value: string) { this.headers[key] = value; },
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}

test("authentication and current owner authorization precede every report read", async () => {
  let owner = false;
  let loads = 0;
  const report = parseActivationResult(response([10, 5, 7, 3]), asOf);
  const handler = activationReportHandler(async () => owner, async () => { loads++; return report; });
  const run = async (id?: string) => {
    const res = mockResponse();
    await handler({ user: id ? { id } : undefined } as any, res as any);
    assert.equal(res.headers["Cache-Control"], "no-store");
    return res;
  };
  assert.equal((await run()).code, 401);
  assert.equal((await run("member")).code, 403);
  assert.equal(loads, 0);
  owner = true;
  assert.deepEqual((await run("owner")).body, report);
  owner = false;
  assert.equal((await run("owner")).code, 403);
  assert.equal(loads, 1);
});

test("query and authorization errors are sanitized, never replaced with zero counts", async () => {
  for (const failAuthorization of [false, true]) {
    const handler = activationReportHandler(async () => {
      if (failAuthorization) throw new Error("private database details");
      return true;
    }, async () => { throw new Error("private upstream details"); });
    const res = mockResponse();
    await handler({ user: { id: "owner" } } as any, res as any);
    assert.equal(res.code, 503);
    assert.ok(!JSON.stringify(res.body).includes("private"));
    assert.ok(!JSON.stringify(res.body).includes("signups"));
  }
});

test("verified journey outcomes map to Pulse, while intent and failures do not", () => {
  const cases = [
    ["auth_completed", { method: "password", intent: "signup" }, "signup"],
    ["health_connected", { provider: "apple_health", location: "health_devices" }, "health_connect"],
    ["activity_logged", { source: "manual", location: "track_activity" }, "activity_logged"],
  ] as const;
  for (const [name, data, expected] of cases) {
    const mapped = pulseFromExistingEvent(name, data);
    assert.equal(mapped?.event, expected);
    const envelope = safePulseEnvelope(mapped!.event, mapped!.properties, "production");
    assert.equal(envelope?.environment, "production");
    assert.equal(envelope?.instrumentation_test, false);
    assert.ok(!("user_id" in envelope!));
  }
  for (const name of ["auth_started", "auth_failed", "health_connect_started", "health_connect_failed", "activity_log_failed"]) {
    assert.equal(pulseFromExistingEvent(name, {}), null);
  }
  assert.equal(pulseFromExistingEvent("auth_completed", { method: "google", intent: "signup" }), null);
});
