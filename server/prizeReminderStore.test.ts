import test from "node:test";
import assert from "node:assert/strict";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "../shared/schema";
import { PRIZE_REMINDER, type ReminderCampaignRow } from "./prizeReminderCampaign";
import { prizeReminderRepository } from "./prizeReminderStore";

const now = new Date("2026-10-01T10:00:00Z");
const campaign: ReminderCampaignRow = {
  id: PRIZE_REMINDER.id, scheduledAt: now, expiresAt: new Date(now.getTime() + 600_000),
  snapshotAt: now, status: "sending", lastError: "{}",
};
const campaignResult = [
  campaign.id, campaign.scheduledAt.toISOString(), campaign.expiresAt.toISOString(),
  campaign.status, campaign.snapshotAt!.toISOString(), campaign.lastError,
];

// Real Drizzle query construction/mapping/transaction code, with ONLY a fake
// driver. No pool, database URL, socket, auth runtime or push runtime is loaded.
function fixture(answers: unknown[][][] = [], failOn?: string) {
  const queries: Array<{ text: string; params: unknown[] }> = [];
  const client = {
    async query(config: { text: string }, params: unknown[] = []) {
      queries.push({ text: config.text, params });
      if (failOn && config.text.includes(failOn)) throw new Error("isolated driver failure");
      const boundary = /^(begin|commit|rollback)\b/.test(config.text);
      return { rows: boundary ? [] : answers.shift() ?? [], rowCount: 0 };
    },
  };
  const store = drizzle({ client: client as any, schema });
  let loadedAt: Date | undefined;
  let standingsCalls = 0;
  const repository = prizeReminderRepository(store, async (_tx, _challenge, at) => {
    loadedAt = at;
    standingsCalls++;
    return {
      scores: { individuals: [], teams: [], entriesCount: 0 }, manualReviews: [],
      prizeEligibility: { requiredMembers: 20, qualifyingMembers: 3, eligible: false },
    };
  });
  return { repository, queries, loadedAt: () => loadedAt, standingsCalls: () => standingsCalls };
}

test("store audience SQL joins existing accounts, restricts native platforms and binds user identity", async () => {
  const maliciousLookingId = "account' OR 1=1--";
  const { repository, queries } = fixture([[["device", maliciousLookingId, "fake-token", "ios", null, { challengeAnnouncement: false }]]]);
  const rows = await repository.audience(maliciousLookingId);
  assert.equal(rows[0].notificationPrefs?.challengeAnnouncement, false);
  const query = queries[0];
  assert.match(query.text, /inner join "users"/);
  assert.match(query.text, /"push_tokens"\."platform" in \(\$1, \$2\)/);
  assert.match(query.text, /"users"\."id" = \$3/);
  assert.deepEqual(query.params, ["ios", "android", maliciousLookingId]);
  assert.ok(!query.text.includes(maliciousLookingId));
});

test("real store transaction holds campaign FOR UPDATE and guards claims by campaign plus pending status", async () => {
  const { repository, queries } = fixture([[campaignResult], [["delivery"]], []]);
  await repository.transaction(async tx => {
    await tx.campaign(true);
    assert.equal(await tx.updateDelivery("delivery", "pending", "attempting", now), true);
    await tx.inbox("recipient");
  });
  assert.match(queries[0].text, /^begin/);
  assert.match(queries[1].text, /for update$/);
  assert.deepEqual(queries[1].params, [PRIZE_REMINDER.id]);
  const update = queries.find(q => q.text.startsWith("update"))!;
  assert.match(update.text, /"campaign_id" = \$\d+/);
  assert.match(update.text, /"status" = \$\d+/);
  assert.ok(update.params.includes("pending"));
  assert.ok(update.params.includes(PRIZE_REMINDER.id));
  const inbox = queries.find(q => q.text.includes('insert into "app_notifications"'))!;
  assert.ok(inbox.params.includes("challengeAnnouncement"));
  assert.ok(inbox.params.includes(PRIZE_REMINDER.body));
  assert.match(queries.at(-1)!.text, /^commit/);
});

test("approval snapshot and recipient insertion are in one actual Drizzle transaction", async () => {
  const { repository, queries } = fixture([[campaignResult], []]);
  assert.equal(await repository.transaction(tx => tx.create(campaign, ["first", "second"])), true);
  assert.match(queries[0].text, /^begin/);
  assert.match(queries[1].text, /insert into "challenge_push_campaigns"/);
  assert.match(queries[1].text, /on conflict do nothing/);
  assert.match(queries[2].text, /insert into "challenge_push_deliveries"/);
  assert.deepEqual(queries[2].params, [PRIZE_REMINDER.id, "first", PRIZE_REMINDER.id, "second"]);
  assert.match(queries[3].text, /^commit/);
});

test("losing concurrent approval waits for existing snapshot and never inserts its own recipients", async () => {
  const { repository, queries } = fixture([[], [campaignResult]]);
  assert.equal(await repository.transaction(tx => tx.create(campaign, ["losing-request-user"])), false);
  assert.match(queries[2].text, /for update$/);
  assert.ok(!queries.some(q => q.text.includes('insert into "challenge_push_deliveries"')));
  assert.ok(!queries.some(q => q.params.includes("losing-request-user")));
});

test("inbox persistence failure rolls back the transaction containing the claim", async () => {
  const { repository, queries } = fixture([[campaignResult], [["delivery"]]], 'insert into "app_notifications"');
  await assert.rejects(repository.transaction(async tx => {
    await tx.campaign(true);
    await tx.updateDelivery("delivery", "pending", "attempting", now);
    await tx.inbox("recipient");
  }));
  assert.match(queries.at(-1)!.text, /^rollback/);
  assert.ok(!queries.some(q => q.text.startsWith("commit")));
});

test("published challenge lookup uses share lock and delegates actual eligibility calculation with supplied clock", async () => {
  const challengeResult = [
    PRIZE_REMINDER.challengeId, "October", "", "2026-10-01", "2026-10-14", "Africa/Johannesburg",
    10000, 10000, "published", "owner", now.toISOString(), null, null,
  ];
  const { repository, queries, loadedAt, standingsCalls } = fixture([[challengeResult]]);
  const current = await repository.challenge(now);
  assert.equal(current.eligibility?.requiredMembers, 20);
  assert.equal(standingsCalls(), 1);
  assert.equal(loadedAt(), now);
  assert.match(queries[0].text, /for share$/);
  assert.deepEqual(queries[0].params, [PRIZE_REMINDER.challengeId]);
});