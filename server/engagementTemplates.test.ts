import test from "node:test";
import assert from "node:assert/strict";
import { buildEngagementNotification, engagementTemplateIds } from "./engagementTemplates";
import { pushDestination } from "../client/src/lib/pushDestination";

test("ten reachable templates are stable per source event and keep deep links", () => {
  assert.equal(engagementTemplateIds.length, 10);
  assert.equal(new Set(engagementTemplateIds).size, 10);
  const seen = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const contexts = [
      { type: "teammateActivity" as const, teamId: "crew-1", teamName: "Morning Crew", key: `team:${i}` },
      { type: "closeRank" as const, challengeId: "challenge-1", challengeName: "November Challenge",
        gap: 150, rank: 2, key: `gap:${i}` },
      { type: "challengeDeadline" as const, challengeId: "challenge-1", challengeName: "November Challenge",
        minutes: 119, key: `deadline:${i}` },
    ];
    for (const context of contexts) {
      const payload = buildEngagementNotification(context);
      seen.add(payload.data.templateId);
      assert.deepEqual(buildEngagementNotification(context), payload);
      assert.equal(payload.data.engagementKey, context.key);
      assert.equal(payload.type, context.type);
      assert.equal(pushDestination(payload.url), payload.url);
      assert.notEqual(payload.url, "/");
      assert.notEqual(payload.title, "Your team is moving");
      if (context.type === "teammateActivity") {
        assert.match(payload.body, /Morning Crew/);
        assert.match(payload.body, /today/);
        assert.ok(!/workout|personal best|won|record-breaking/i.test(payload.body));
      } else if (context.type === "closeRank") {
        assert.match(payload.body, /150 cal/); assert.match(payload.body, /#2/);
      } else {
        assert.match(payload.body, /119 minutes/);
        assert.ok(!payload.body.includes("2 hours"));
      }
    }
  }
  assert.deepEqual([...seen].sort(), [...engagementTemplateIds].sort());
});
test("invalid context cannot produce a misleading notification", () => {
  const gap = { type: "closeRank" as const, challengeId: "c", challengeName: "Challenge", gap: 1, rank: 2, key: "key" };
  for (const value of [0, -1, 201, NaN, Infinity, 1.5]) {
    assert.throws(() => buildEngagementNotification({ ...gap, gap: value }));
  }
  for (const minutes of [0, -1, 126, NaN, 1.5]) {
    assert.throws(() => buildEngagementNotification({
      type: "challengeDeadline", challengeId: "c", challengeName: "Challenge", minutes, key: "key",
    }));
  }
  assert.throws(() => buildEngagementNotification({ type: "teammateActivity", teamId: "", teamName: "Team", key: "k" }));
  assert.throws(() => buildEngagementNotification({ ...gap, key: "" }));
});
