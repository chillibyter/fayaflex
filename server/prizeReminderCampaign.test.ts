import test from "node:test";
import assert from "node:assert/strict";
import { DECEMBER_JOIN_DEFINITION, DECEMBER_JOIN_PUSH, decemberJoinBlock, reminderPayload,
  PRIZE_REMINDER, PrizeReminderService, REMINDER_ATTEMPT_STALE_MS, aggregateReminderOutcome,
  eligibleReminderAudience, prizeReminderPayload, readReminderManifest, reminderChallengeBlock, reminderFingerprint,
  type ReminderAudienceRow, type ReminderCampaignRow, type ReminderChallenge, type ReminderDelivery,
  type ReminderDeliveryStatus, type ReminderOwner, type ReminderProvider, type ReminderRepository, type ReminderSession,
} from "./prizeReminderCampaign";
import type { PrizeEligibility } from "../shared/globalChallenge";
import { pushDestination } from "../client/src/lib/pushDestination";

const due = new Date("2026-10-01T10:00:00Z");
const production = { NODE_ENV: "production" };
const challenge: ReminderChallenge = {
  id: PRIZE_REMINDER.challengeId, status: "published", startDate: "2026-10-01", endDate: "2026-10-14",
  timezone: "Africa/Johannesburg", teamPrizeCents: 10000, individualPrizeCents: 10000, finalizedAt: null,
};
const token = (id: string, userId = id, platform = "android"): ReminderAudienceRow => ({
  id, userId, platform, token: `fake-provider-token-${id}`, webSubscription: null, notificationPrefs: null,
});

// Isolated memory-only repository with rollback and serialized transactions.
// Mirrors the adapter's campaign row lock; never imports db/auth/pushService or
// connects to any database/provider. Concurrency tests use independent services.
class MemoryRepository implements ReminderRepository {
  owners = new Map<string, ReminderOwner>([["owner", { id: "owner", isPlatformOwner: true }],
    ["member", { id: "member", isPlatformOwner: false }]]);
  row: ReminderCampaignRow | undefined;
  rows: ReminderDelivery[] = [];
  devices: ReminderAudienceRow[] = [token("a"), token("b", "a", "ios"), token("c")];
  current: ReminderChallenge | undefined = { ...challenge };
  eligibility: PrizeEligibility | undefined = { requiredMembers: 20, qualifyingMembers: 3, eligible: false };
  inboxes: string[] = [];
  created = 0;
  audienceReads = 0;
  afterInbox: (() => void) | undefined;
  failAfterSubmission = false;
  stopBeforeClaim = false;
  private tail = Promise.resolve();
  async transaction<T>(fn: (tx: ReminderSession) => Promise<T>): Promise<T> {
    const before = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await before;
    const backup = structuredClone({ row: this.row, rows: this.rows, inboxes: this.inboxes, created: this.created });
    try { return await fn(this); }
    catch (error) { Object.assign(this, backup); throw error; }
    finally { release(); }
  }
  async owner(id: string) { return this.owners.get(id); }
  async campaign() {
    if (this.row && this.stopBeforeClaim) throw new Error("simulated restart before dispatch");
    return this.row;
  }
  async challenge() { return { challenge: this.current, eligibility: this.eligibility }; }
  async audience(userId?: string) {
    this.audienceReads++;
    return structuredClone(this.devices.filter(d => !userId || d.userId === userId));
  }
  async deliveries() { return structuredClone(this.rows); }
  async create(campaign: ReminderCampaignRow, userIds: string[]) {
    if (this.row) return false;
    this.row = structuredClone(campaign);
    this.created++;
    this.rows = userIds.map((userId, i) => ({
      id: `delivery-${i}`, campaignId: campaign.id, userId, status: "pending", claimedAt: null, finishedAt: null,
    }));
    return true;
  }
  async updateDelivery(id: string, from: string, to: ReminderDeliveryStatus, now: Date) {
    if (this.failAfterSubmission && to === "sent") throw new Error("simulated persistence failure after acceptance");
    const row = this.rows.find(d => d.id === id && d.status === from);
    if (!row) return false;
    row.status = to;
    if (to === "attempting") row.claimedAt = now;
    else row.finishedAt = now;
    return true;
  }
  async updateCampaign(status: string) { if (this.row) this.row.status = status; }
  async inbox(id: string) { this.inboxes.push(id); this.afterInbox?.(); }
}
function fixture(env = production, now = () => due) {
  const store = new MemoryRepository();
  const submissions: string[] = [];
  const provider: ReminderProvider = {
    ready: () => true,
    async send(tokens, payload) {
      assert.deepEqual(payload, prizeReminderPayload);
      submissions.push(...tokens.map(t => t.id));
      await new Promise(resolve => setTimeout(resolve, 1));
      return tokens.map(t => ({ deviceId: t.id, outcome: "accepted" }));
    },
  };
  const service = new PrizeReminderService(store, provider, env, now);
  return { store, provider, service, submissions };
}
async function approveWithoutDispatch(service: PrizeReminderService, store: MemoryRepository) {
  store.stopBeforeClaim = true;
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), /restart before dispatch/);
  // A barrier waits for all four drain workers to unwind before simulating the
  // restarted process. The committed snapshot remains entirely pending.
  await store.transaction(async () => undefined);
  store.stopBeforeClaim = false;
  assert.ok(store.rows.every(row => row.status === "pending"));
}

test("exact approved native announcement and challenge link", () => {
  assert.equal(prizeReminderPayload.type, "challengeAnnouncement");
  assert.equal(prizeReminderPayload.title, "Keep your watch charged. Keep moving!");
  assert.equal(prizeReminderPayload.body, "Keep your smartwatch charged and log or sync your calories daily in FayaFlex to stay in the running for the prize. Invite your friends to join and record qualifying activity—20 qualifying participants are needed to unlock the prize!");
  assert.equal(prizeReminderPayload.url, `/global-challenges/${PRIZE_REMINDER.challengeId}`);
});

test("GET preview is read-only, has exact contract and distinct account/device counts", async () => {
  const { service, store, submissions } = fixture();
  const response = await service.preview("owner");
  assert.deepEqual(Object.keys(response).sort(), ["approvalExpiresAt", "blockedReason", "body", "campaignId", "canResumePending", "canSend", "counts", "eligibleDevices", "eligibleUsers", "status", "title"]);
  assert.deepEqual(response.counts, { pending: 0, attempting: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 });
  assert.equal(response.eligibleUsers, 2);
  assert.equal(response.eligibleDevices, 3);
  assert.equal(response.status, "ready");
  assert.equal(response.canSend, true);
  assert.equal(response.canResumePending, false);
  assert.equal(response.approvalExpiresAt, null);
  assert.equal(response.blockedReason, null);
  await service.preview("owner");
  assert.equal(store.created, 0);
  assert.equal(store.rows.length, 0);
  assert.equal(store.inboxes.length, 0);
  assert.deepEqual(submissions, []);
});

test("anonymous, missing and ordinary accounts cannot preview or send; role is read freshly", async () => {
  const { service, store, submissions } = fixture();
  for (const [id, status] of [[undefined, 401], ["deleted", 401], ["member", 403]] as const) {
    await assert.rejects(service.preview(id), { status });
    await assert.rejects(service.send(id, PRIZE_REMINDER.confirmation), { status });
  }
  await service.preview("owner");
  store.owners.set("owner", { id: "owner", isPlatformOwner: false });
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), { status: 403 });
  assert.equal(store.created, 0);
  assert.deepEqual(submissions, []);
});

test("configured owner is environment-specific, never inferred from account email/team", async () => {
  const { store, provider } = fixture();
  const configured = new PrizeReminderService(store, provider, { ...production, FAYAFLEX_OWNER_USER_ID: "member" }, () => due);
  assert.equal((await configured.preview("member")).canSend, true);
  const otherEnvironment = new PrizeReminderService(store, provider, { ...production, FAYAFLEX_OWNER_USER_ID: "other" }, () => due);
  await assert.rejects(otherEnvironment.preview("member"), { status: 403 });
});

test("exact confirmation and production gate are required before any snapshot or push", async () => {
  const { service, store, submissions } = fixture();
  for (const confirmation of [undefined, null, "", true, "send_prize_reminder", "SEND_PRIZE_REMINDER "])
    await assert.rejects(service.send("owner", confirmation), { status: 400 });
  const development = new PrizeReminderService(store, fixture().provider, { NODE_ENV: "development" }, () => due);
  assert.equal((await development.preview("owner")).status, "production_only");
  assert.equal((await development.preview("owner")).canSend, false);
  await assert.rejects(development.send("owner", PRIZE_REMINDER.confirmation), { status: 409 });
  assert.equal(store.created, 0);
  assert.deepEqual(submissions, []);
});

test("native only, challengeAnnouncement preference exclusion, deduped physical endpoints", async () => {
  const { store, service, submissions } = fixture();
  store.devices.push(token("browser", "web-only", "web"), token("desktop", "desktop", "desktop"),
    { ...token("excluded"), notificationPrefs: { challengeAnnouncement: false } },
    { ...token("duplicate", "another-account", "ios"), token: store.devices[0].token });
  const preview = await service.preview("owner");
  assert.equal(preview.eligibleUsers, 2);
  assert.equal(preview.eligibleDevices, 3);
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(new Set(submissions), new Set(["a", "b", "c"]));
  assert.equal(result.counts.sent, 2); // counts are durable user outcomes, not devices
  assert.equal(result.status, "completed");
  assert.equal(result.canSend, false);
});

test("null/missing preference defaults enabled but explicit challenge opt-out excludes", () => {
  assert.equal(eligibleReminderAudience([token("a"), { ...token("b"), notificationPrefs: {} },
    { ...token("c"), notificationPrefs: { challengeAnnouncement: false } }]).length, 2);
});

test("APNs hex endpoints are case-normalized for deduplication and pre-send rechecks; FCM is case-sensitive", async () => {
  const lower = "abcdef01".repeat(8);
  const first = { ...token("first", "first-user", "ios"), token: lower };
  const duplicate = { ...token("second", "second-user", "ios"), token: lower.toUpperCase() };
  assert.equal(reminderFingerprint(first), reminderFingerprint(duplicate));
  assert.equal(eligibleReminderAudience([first, duplicate]).length, 1);
  const fcmLower = { ...token("fcm-a"), token: "fcm-CaseSensitive" };
  const fcmUpper = { ...token("fcm-b"), token: "FCM-CASESENSITIVE" };
  assert.notEqual(reminderFingerprint(fcmLower), reminderFingerprint(fcmUpper));
  assert.equal(eligibleReminderAudience([fcmLower, fcmUpper]).length, 2);
  const { store, service, submissions } = fixture();
  store.devices = [first, duplicate];
  store.afterInbox = () => { store.devices[0].token = lower.toUpperCase(); };
  const preview = await service.preview("owner");
  assert.equal(preview.eligibleUsers, 1);
  assert.equal(preview.eligibleDevices, 1);
  const sent = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, ["first"]);
  assert.equal(sent.counts.sent, 1);
});

test("challenge publication, verified dates, active dates, prizes and current threshold guard approved copy", async () => {
  const { store, service } = fixture();
  const patches: Partial<ReminderChallenge>[] = [
    { status: "draft" }, { status: "cancelled" }, { status: "finalized" }, { finalizedAt: due },
    { startDate: "2026-11-01" }, { endDate: "2026-10-15" }, { timezone: "UTC" },
    { teamPrizeCents: 0 }, { individualPrizeCents: 0 },
  ];
  for (const patch of patches) {
    store.current = { ...challenge, ...patch };
    assert.equal((await service.preview("owner")).canSend, false);
    await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), { status: 409 });
  }
  store.current = { ...challenge };
  store.eligibility = { requiredMembers: 20, qualifyingMembers: 20, eligible: true };
  assert.equal((await service.preview("owner")).status, "prize_already_unlocked");
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), { status: 409 });
  store.eligibility = { requiredMembers: 25, qualifyingMembers: 3, eligible: false };
  assert.equal((await service.preview("owner")).status, "prize_condition_unverified");
  assert.equal(store.created, 0);
  const eligibility = { requiredMembers: 20, qualifyingMembers: 3, eligible: false };
  assert.equal(reminderChallengeBlock(challenge, eligibility, new Date("2026-09-30T21:59:59Z")), "challenge_not_active");
  assert.equal(reminderChallengeBlock(challenge, eligibility, new Date("2026-10-06T22:00:00Z")), "entries_closed");
  assert.equal(reminderChallengeBlock(challenge, eligibility, new Date("2026-10-14T22:00:00Z")), "challenge_not_active");
});

test("provider readiness blocks initial approval without writes", async () => {
  const { service, provider, store } = fixture();
  provider.ready = t => t.platform !== "ios";
  assert.equal((await service.preview("owner")).status, "providers_unavailable");
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), { status: 409 });
  assert.equal(store.created, 0);
});

test("empty eligible audience is blocked, not silently declared sent", async () => {
  const { service, store } = fixture();
  store.devices = [token("web", "web", "web")];
  assert.equal((await service.preview("owner")).status, "no_eligible_devices");
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), { status: 409 });
  assert.equal(store.created, 0);
});

test("multiple concurrent approvals/workers and repeated clicks submit each device and inbox once", async () => {
  const { store, provider, service, submissions } = fixture();
  const second = new PrizeReminderService(store, provider, production, () => due);
  const responses = await Promise.all(Array.from({ length: 10 }, (_, i) =>
    (i % 2 ? service : second).send("owner", PRIZE_REMINDER.confirmation)));
  assert.equal(store.created, 1);
  assert.equal(store.rows.length, 2);
  assert.equal(submissions.length, 3);
  assert.equal(new Set(submissions).size, 3);
  assert.equal(store.inboxes.length, 2);
  const manifest = readReminderManifest(store.row!);
  assert.equal(manifest.approvedBy, "owner");
  assert.equal(manifest.approvedAt, due.toISOString());
  assert.equal(manifest.targets.length, 2);
  assert.ok(!store.row!.lastError!.includes("fake-provider-token"));
  assert.ok(responses.every(r => !r.canSend));
  const restarted = new PrizeReminderService(store, provider, production, () => due);
  await restarted.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(submissions.length, 3);
});

test("preference recheck immediately before provider suppresses an account opted out after claiming", async () => {
  const { store, service, submissions } = fixture();
  store.afterInbox = () => {
    const id = store.inboxes.at(-1);
    store.devices.filter(t => t.userId === id).forEach(t => { t.notificationPrefs = { challengeAnnouncement: false }; });
  };
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, []);
  assert.equal(result.counts.skipped, 2);
});

test("qualification recheck immediately before provider stops copy that became false after claiming", async () => {
  const { store, service, submissions } = fixture();
  store.afterInbox = () => { store.eligibility = { requiredMembers: 20, qualifyingMembers: 20, eligible: true }; };
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, []);
  assert.equal(result.counts.skipped, 2);
});

test("devices added or rotated after approval are outside the durable snapshot", async () => {
  const { store, service, submissions } = fixture();
  store.afterInbox = () => {
    store.devices.push(token("new-device", "a"));
    const device = store.devices.find(t => t.id === "c")!;
    device.token = "fake-rotated-token";
  };
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(new Set(submissions), new Set(["a", "b"]));
  assert.equal(result.eligibleDevices, 3); // immutable authorized target count
  assert.equal(result.counts.skipped, 1);
});

test("readiness loss after approval becomes failed without provider call or retry", async () => {
  const { service, provider, store, submissions } = fixture();
  await approveWithoutDispatch(service, store);
  provider.ready = () => false;
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(result.counts.failed, 2);
  assert.deepEqual(submissions, []);
  await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, []);
});

test("definitive rejection and ambiguous exception are terminal, never retried across restart", async () => {
  const { store, service, provider } = fixture();
  let calls = 0;
  provider.send = async tokens => {
    calls++;
    if (tokens.some(t => t.id === "a")) return tokens.map(t => ({ deviceId: t.id, outcome: "rejected" }));
    throw new Error("connection lost after possible acceptance");
  };
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(result.counts.failed, 1);
  assert.equal(result.counts.uncertain, 1);
  assert.equal(result.counts.sent, 0);
  assert.equal(result.status, "needs_review");
  const restarted = new PrizeReminderService(store, provider, production, () => due);
  await restarted.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(calls, 2);
});

test("ambiguous per-device result or malformed sender response cannot be labeled submitted", () => {
  const tokens = [token("a"), token("b")];
  assert.equal(aggregateReminderOutcome(tokens, [{ deviceId: "a", outcome: "accepted" }]), "uncertain");
  assert.equal(aggregateReminderOutcome(tokens, [{ deviceId: "a", outcome: "accepted" }, { deviceId: "a", outcome: "accepted" }]), "uncertain");
  assert.equal(aggregateReminderOutcome(tokens, [{ deviceId: "a", outcome: "accepted" }, { deviceId: "b", outcome: "uncertain" }]), "uncertain");
  assert.equal(aggregateReminderOutcome(tokens, [{ deviceId: "a", outcome: "accepted" }, { deviceId: "b", outcome: "rejected" }]), "failed");
});

test("crash after acceptance preserves attempting; GET projects uncertainty without writing; confirmed restart never resends", async () => {
  let clock = due;
  const { store, service, submissions, provider } = fixture(production, () => clock);
  store.failAfterSubmission = true;
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), /persistence failure/);
  // Other workers may still complete in the background, but all provider calls
  // are bounded. Wait for every mocked worker before inspecting the ledger.
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(store.rows.filter(r => r.status === "attempting").length, 2);
  assert.equal(submissions.length, 3);
  clock = new Date(due.getTime() + REMINDER_ATTEMPT_STALE_MS + 1);
  const preview = await service.preview("owner");
  assert.equal(preview.counts.uncertain, 2);
  assert.ok(store.rows.every(r => r.status === "attempting")); // GET never writes
  store.failAfterSubmission = false;
  const restarted = new PrizeReminderService(store, provider, production, () => clock);
  const result = await restarted.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(result.counts.uncertain, 2);
  assert.equal(submissions.length, 3);
  assert.equal(store.inboxes.length, 2);
});

test("expired or newly unlocked approved queue is skipped; no stale prize message", async () => {
  const { service, store, submissions } = fixture();
  await approveWithoutDispatch(service, store);
  store.eligibility = { requiredMembers: 20, qualifyingMembers: 20, eligible: true };
  const result = await service.send("owner", PRIZE_REMINDER.confirmation);
  assert.equal(result.counts.skipped, 2);
  assert.equal(submissions.length, 0);
  const expired = fixture();
  await approveWithoutDispatch(expired.service, expired.store);
  const later = new PrizeReminderService(expired.store, expired.provider, production, () => new Date(due.getTime() + 600_001));
  const expiredPreview = await later.preview("owner");
  assert.equal(expiredPreview.status, "expired");
  assert.equal(expiredPreview.blockedReason, "approval_expired");
  assert.equal(expiredPreview.canResumePending, false);
  assert.equal((await later.send("owner", PRIZE_REMINDER.confirmation)).counts.skipped, 2);
  assert.equal(expired.submissions.length, 0);
});

test("a restarted approved campaign only drains pending frozen users on explicit reconfirmation", async () => {
  const { service, store, provider, submissions } = fixture();
  await approveWithoutDispatch(service, store);
  store.devices.push(token("new-account-device", "new-account"));
  store.devices.filter(t => t.userId === "a").forEach(t => { t.notificationPrefs = { challengeAnnouncement: false }; });
  const restarted = new PrizeReminderService(store, provider, production, () => due);
  const preview = await restarted.preview("owner");
  assert.equal(preview.counts.pending, 2);
  assert.equal(preview.eligibleUsers, 2);
  assert.equal(preview.eligibleDevices, 3);
  assert.equal(preview.canSend, false);
  assert.equal(preview.canResumePending, true);
  assert.equal(preview.blockedReason, null);
  assert.equal(preview.status, "pending_confirmation");
  assert.equal(preview.approvalExpiresAt, new Date(due.getTime() + 600_000).toISOString());
  assert.deepEqual(submissions, []); // preview/restart never auto-dispatch
  const result = await restarted.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, ["c"]);
  assert.equal(result.counts.sent, 1);
  assert.equal(result.counts.skipped, 1);
  assert.equal(store.created, 1);
});

test("resume eligibility reflects only frozen pending recipients and current guards without mutating the queue", async () => {
  const { service, store, provider, submissions } = fixture();
  await approveWithoutDispatch(service, store);
  store.eligibility = { requiredMembers: 20, qualifyingMembers: 20, eligible: true };
  let preview = await service.preview("owner");
  assert.equal(preview.canResumePending, false);
  assert.equal(preview.blockedReason, "prize_already_unlocked");
  assert.equal(preview.status, "blocked");
  store.eligibility = { requiredMembers: 20, qualifyingMembers: 3, eligible: false };
  provider.ready = () => false;
  preview = await service.preview("owner");
  assert.equal(preview.canResumePending, false);
  assert.equal(preview.blockedReason, "providers_unavailable");
  provider.ready = () => true;
  store.devices.forEach(t => { t.notificationPrefs = { challengeAnnouncement: false }; });
  preview = await service.preview("owner");
  assert.equal(preview.canResumePending, false);
  assert.equal(preview.blockedReason, "no_eligible_pending_devices");
  assert.equal(preview.counts.pending, 2);
  assert.ok(store.rows.every(row => row.status === "pending"));
  assert.deepEqual(submissions, []);
});

test("explicit resume may finish pending accounts beside uncertain outcomes, but never reattempt uncertain accounts", async () => {
  const { service, store, provider, submissions } = fixture();
  await approveWithoutDispatch(service, store);
  store.rows.find(row => row.userId === "a")!.status = "uncertain";
  const restarted = new PrizeReminderService(store, provider, production, () => due);
  const preview = await restarted.preview("owner");
  assert.equal(preview.counts.uncertain, 1);
  assert.equal(preview.counts.pending, 1);
  assert.equal(preview.canResumePending, true);
  assert.equal(preview.canSend, false);
  await assert.rejects(restarted.send("owner", undefined), { status: 400 });
  assert.deepEqual(submissions, []);
  const result = await restarted.send("owner", PRIZE_REMINDER.confirmation);
  assert.deepEqual(submissions, ["c"]);
  assert.equal(result.counts.sent, 1);
  assert.equal(result.counts.uncertain, 1);
  assert.equal(result.canResumePending, false);
  assert.equal(result.blockedReason, "uncertain_attempts_require_review");
});

test("resume action is unavailable while an authorized attempt is still in flight", async () => {
  const { service, store } = fixture();
  await approveWithoutDispatch(service, store);
  const active = store.rows.find(row => row.userId === "a")!;
  active.status = "attempting";
  active.claimedAt = due;
  const preview = await service.preview("owner");
  assert.equal(preview.status, "sending");
  assert.equal(preview.counts.attempting, 1);
  assert.equal(preview.counts.pending, 1);
  assert.equal(preview.canResumePending, false);
  assert.equal(preview.blockedReason, "attempts_in_progress");
});

test("invalid durable snapshot requires explicit review rather than falling back or re-snapshotting", async () => {
  const { store, service, submissions } = fixture();
  await service.send("owner", PRIZE_REMINDER.confirmation);
  store.row!.lastError = "unstructured legacy error";
  await assert.rejects(service.preview("owner"), /SNAPSHOT_INVALID_REVIEW_REQUIRED/);
  await assert.rejects(service.send("owner", PRIZE_REMINDER.confirmation), /SNAPSHOT_INVALID_REVIEW_REQUIRED/);
  assert.equal(store.created, 1);
  assert.equal(submissions.length, 3);
});
test("December join invitation is open only while new entries are accepted", () => {
  const december = {
    id: DECEMBER_JOIN_PUSH.challengeId, status: "published", startDate: "2026-12-15", endDate: "2027-01-02",
    timezone: "Africa/Johannesburg", teamPrizeCents: 200000, individualPrizeCents: 100000, finalizedAt: null,
  };
  assert.equal(decemberJoinBlock(december, new Date("2026-12-09T10:00:00Z")), null);
  assert.equal(decemberJoinBlock(december, new Date("2026-12-20T10:00:00Z")), null, "late entry stays open after the start");
  assert.equal(decemberJoinBlock(december, new Date("2027-01-02T21:59:59Z")), null);
  assert.equal(decemberJoinBlock(december, new Date("2027-01-02T22:00:00Z")), "entries_closed");
  assert.equal(decemberJoinBlock({ ...december, id: "other" }, new Date("2026-12-09T10:00:00Z")), "challenge_unavailable");
  assert.equal(decemberJoinBlock({ ...december, status: "draft" }, new Date("2026-12-09T10:00:00Z")), "challenge_unavailable");
  assert.equal(decemberJoinBlock({ ...december, finalizedAt: new Date() }, new Date("2026-12-09T10:00:00Z")), "challenge_unavailable");
  assert.equal(DECEMBER_JOIN_DEFINITION.excludeEntrants, true);
  assert.equal(reminderPayload(DECEMBER_JOIN_DEFINITION).url, `/global-challenges/${DECEMBER_JOIN_PUSH.challengeId}#join`);
  assert.equal(pushDestination(reminderPayload(DECEMBER_JOIN_DEFINITION).url), `/global-challenges/${DECEMBER_JOIN_PUSH.challengeId}#join`);
  assert.notEqual(DECEMBER_JOIN_DEFINITION.id, PRIZE_REMINDER.id);
  assert.equal(DECEMBER_JOIN_DEFINITION.closesAt(december).toISOString(), "2027-01-02T22:00:00.000Z");
});
