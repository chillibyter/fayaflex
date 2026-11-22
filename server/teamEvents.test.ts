import test from "node:test";
import assert from "node:assert/strict";
import { decideTeamEvent, type EventSource } from "./teamEventLogic";
import { teamEventPageQuery, teamEventSchema } from "../shared/teamEvents";
import { teamEventHandler } from "./teamEventRoutes";

const baseline = new Date("2026-11-22T08:00:00Z");
const now = new Date("2026-11-22T09:00:00Z");
const source: EventSource = {
  key: "record:one:team", value: 100, teamId: "team", actorId: "member",
  kind: "personal_record", title: "Record", detail: "daily steps", occurredAt: now,
};

for (const kind of ["personal_record", "rank_change", "join", "challenge_start"] as const) {
  test(`${kind}: first collection creates baseline without historical posts`, () => {
    const result = decideTeamEvent({ ...source, kind }, undefined, baseline, now, true);
    assert.equal(result.event, null);
    assert.equal(result.observation.revision, 1);
  });
  test(`${kind}: repeated identical source creates no new event`, () => {
    assert.equal(decideTeamEvent({ ...source, kind }, { value: 100, revision: 3 }, baseline, now, false).event, null);
  });
}
test("new join/start/record emits once after rollout; old or future source does not", () => {
  for (const kind of ["personal_record", "join", "challenge_start"] as const) {
    assert.ok(decideTeamEvent({ ...source, kind }, undefined, baseline, now, false).event);
    for (const date of ["2026-11-20T08:00:00Z", "2026-11-23T08:00:00Z"]) {
      assert.equal(decideTeamEvent({ ...source, kind, occurredAt: new Date(date) }, undefined, baseline, now, false).event, null);
    }
  }
});
test("rank requires a baseline and distinguishes repeated transitions", () => {
  const rank = { ...source, kind: "rank_change" as const, value: 2 };
  assert.equal(decideTeamEvent(rank, undefined, baseline, now, false).event, null);
  const up = decideTeamEvent(rank, { value: 4, revision: 1 }, baseline, now, false);
  assert.match(up.event!.detail, /Previously #4, now #2/);
  const down = decideTeamEvent({ ...rank, value: 4 }, up.observation, baseline, now, false);
  const upAgain = decideTeamEvent(rank, down.observation, baseline, now, false);
  assert.notEqual(up.event!.eventKey, upAgain.event!.eventKey);
});
test("record corrections and rebounds do not produce repeat celebrations", () => {
  const old = { value: 100, revision: 2 };
  assert.deepEqual(decideTeamEvent({ ...source, value: 50 }, old, baseline, now, false).observation, old);
  assert.equal(decideTeamEvent(source, old, baseline, now, false).event, null);
  assert.ok(decideTeamEvent({ ...source, value: 101 }, old, baseline, now, false).event);
});
test("rejects invalid source values and dates", () => {
  for (const value of [NaN, Infinity, -1, 0, 1.5]) {
    assert.throws(() => decideTeamEvent({ ...source, value }, undefined, baseline, now, false));
  }
  assert.throws(() => decideTeamEvent({ ...source, occurredAt: new Date("bad") }, undefined, baseline, now, false));
});
test("pagination validates bounds and requires a complete stable cursor", () => {
  assert.equal(teamEventPageQuery.parse({ teamId: "one" }).limit, 30);
  for (const query of [{}, { teamId: "one", limit: 51 }, { teamId: "one", limit: -1 },
    { teamId: "one", before: now.toISOString() }, { teamId: "one", beforeId: "id" }]) {
    assert.equal(teamEventPageQuery.safeParse(query).success, false);
  }
});
test("wire contract strips internal keys and refuses unknown kinds", () => {
  const item = { id: "one", teamId: "team", actorId: null, kind: "join", title: "Joined",
    detail: "Team", occurredAt: now.toISOString(), eventKey: "private", email: "hidden" };
  assert.equal("eventKey" in teamEventSchema.parse(item), false);
  assert.equal("email" in teamEventSchema.parse(item), false);
  assert.equal(teamEventSchema.safeParse({ ...item, kind: "unknown" }).success, false);
});

function response() {
  const res = {
    code: 200, body: undefined as any, headers: {} as Record<string, string>,
    setHeader(key: string, value: string) { this.headers[key] = value; return this; },
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
  return res;
}
test("unauthenticated and malformed requests never read data", async () => {
  let calls = 0;
  const handler = teamEventHandler(async () => { calls++; return null; });
  for (const [req, status] of [[{ query: { teamId: "t" } }, 401],
    [{ user: { id: "u" }, query: {} }, 400]] as const) {
    const res = response();
    await handler(req as any, res as any);
    assert.equal(res.code, status);
  }
  assert.equal(calls, 0);
});
test("membership denial is explicit; upstream errors are sanitized", async () => {
  for (const fail of [false, true]) {
    const handler = teamEventHandler(async (userId, query) => {
      assert.equal(userId, "viewer"); assert.equal(query.teamId, "other-team");
      if (fail) throw new Error("sensitive database detail");
      return null;
    });
    const res = response();
    await handler({ user: { id: "viewer" }, query: { teamId: "other-team" } } as any, res as any);
    assert.equal(res.code, fail ? 503 : 403);
    assert.ok(!JSON.stringify(res.body).includes("sensitive"));
    assert.equal(res.headers["Cache-Control"], "private, no-store");
  }
});
