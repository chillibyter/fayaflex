import test from "node:test";
import assert from "node:assert/strict";
import { fcmHttpOutcome, submitFcmCampaignOnce, submitNativeCampaign, type NativeCampaignToken } from "./campaignPushSender";
import { prizeReminderPayload } from "./prizeReminderCampaign";

const token = (id: string, platform = "android"): NativeCampaignToken => ({
  id, token: `fake-${id}`, platform, webSubscription: null,
});

test("detailed sender records provider acceptance, definitive rejection and ambiguous errors separately", async () => {
  const calls: string[] = [];
  const result = await submitNativeCampaign([token("accepted"), token("rejected", "ios"), token("uncertain")], prizeReminderPayload, {
    ready: () => true,
    async submit(device) {
      calls.push(device.id);
      if (device.id === "uncertain") throw new Error("lost connection after possible submission");
      return device.id === "rejected" ? "rejected" : "accepted";
    },
  });
  assert.deepEqual(result, [
    { deviceId: "accepted", outcome: "accepted" }, { deviceId: "rejected", outcome: "rejected" },
    { deviceId: "uncertain", outcome: "uncertain" },
  ]);
  assert.equal(calls.length, 3); // exactly one attempt each; no fallback or retry
});

test("unconfigured providers and web subscriptions never initiate a native submission", async () => {
  let calls = 0;
  const result = await submitNativeCampaign([token("web", "web"), token("android"), token("ios", "ios")], prizeReminderPayload, {
    ready: device => device.platform === "web",
    async submit() { calls++; return "accepted"; },
  });
  assert.equal(calls, 0);
  assert.ok(result.every(r => r.outcome === "rejected"));
});

test("provider timeout is uncertain, with no retry even if acceptance arrives later", async () => {
  let calls = 0;
  let accept!: () => void;
  const result = await submitNativeCampaign([token("late")], prizeReminderPayload, {
    ready: () => true,
    async submit() { calls++; await new Promise<void>(resolve => { accept = resolve; }); return "accepted"; },
  }, 5);
  assert.deepEqual(result, [{ deviceId: "late", outcome: "uncertain" }]);
  accept();
  await new Promise(resolve => setTimeout(resolve, 1));
  assert.equal(calls, 1);
});

test("FCM HTTP v1 acceptance requires a message name; validation rejection and 5xx ambiguity differ", () => {
  assert.equal(fcmHttpOutcome(200, { name: "projects/test-project/messages/test-message" }), "accepted");
  assert.equal(fcmHttpOutcome(200, {}), "uncertain");
  assert.equal(fcmHttpOutcome(200, null), "uncertain");
  for (const status of [400, 401, 403, 404, 429]) assert.equal(fcmHttpOutcome(status, { error: {} }), "rejected");
  for (const status of [408, 500, 503]) assert.equal(fcmHttpOutcome(status, { error: {} }), "uncertain");
});

test("actual FCM adapter makes exactly one POST, preserves approved copy and uses no SDK retries", async () => {
  let calls = 0;
  const result = await submitFcmCampaignOnce("isolated-test-project", token("android"), prizeReminderPayload, {
    async getAccessToken() { return { access_token: "fake-test-token" }; },
  }, async (url, options) => {
    calls++;
    assert.equal(url, "https://fcm.googleapis.com/v1/projects/isolated-test-project/messages:send");
    assert.equal(options?.method, "POST");
    assert.equal(options?.redirect, "error");
    assert.ok(options?.signal);
    const body = JSON.parse(options?.body as string);
    assert.equal(body.message.notification.title, prizeReminderPayload.title);
    assert.equal(body.message.notification.body, prizeReminderPayload.body);
    assert.equal(body.message.data.campaignId, prizeReminderPayload.data?.campaignId);
    assert.equal(body.message.android.notification.channel_id, "fayaflex-default");
    return new Response(JSON.stringify({ name: "projects/isolated-test-project/messages/test" }), { status: 200 });
  });
  assert.equal(calls, 1);
  assert.equal(result, "accepted");
});

test("FCM HTTP ambiguity and network loss never cause automatic POST retry", async () => {
  let calls = 0;
  const credential = { async getAccessToken() { return { access_token: "fake-test-token" }; } };
  const uncertain = await submitFcmCampaignOnce("isolated-test", token("a"), prizeReminderPayload, credential, async () => {
    calls++;
    return new Response(JSON.stringify({ error: {} }), { status: 503 });
  });
  assert.equal(uncertain, "uncertain");
  assert.equal(calls, 1);
  await assert.rejects(submitFcmCampaignOnce("isolated-test", token("a"), prizeReminderPayload, credential, async () => {
    calls++;
    throw new Error("ECONNRESET after possible acceptance");
  }), /ECONNRESET/);
  assert.equal(calls, 2);
});

test("OAuth failure never starts a FCM notification POST", async () => {
  let calls = 0;
  await assert.rejects(submitFcmCampaignOnce("isolated-test", token("a"), prizeReminderPayload, {
    async getAccessToken() { throw new Error("credential unavailable"); },
  }, async () => { calls++; return new Response(); }), /credential unavailable/);
  assert.equal(calls, 0);
});