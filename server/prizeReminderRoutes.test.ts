import test from "node:test";
import assert from "node:assert/strict";
import { ChallengeError } from "./globalChallengeLogic";
import { PRIZE_REMINDER, type ReminderSummary } from "./prizeReminderCampaign";
import { prizeReminderHandler, validReminderSendOrigin } from "./prizeReminderRoutes";

function request(headers: Record<string, string> = {}) {
  return { protocol: "https", get: (key: string) => headers[key.toLowerCase()] };
}
function response() {
  return {
    code: 200, body: undefined as unknown, headers: {} as Record<string, string>,
    set(name: string, value: string) { this.headers[name] = value; return this; },
    status(code: number) { this.code = code; return this; },
    json(body: unknown) { this.body = body; return this; },
  };
}
const summary: ReminderSummary = {
  campaignId: PRIZE_REMINDER.id, title: PRIZE_REMINDER.title, body: PRIZE_REMINDER.body,
  eligibleUsers: 2, eligibleDevices: 3, status: "ready", canSend: true,
  canResumePending: false, approvalExpiresAt: null, blockedReason: null,
  counts: { pending: 0, attempting: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 },
};

test("HTTP GET is no-store and passes authenticated server identity, not body identity", async () => {
  let id: string | undefined;
  let sends = 0;
  const handler = prizeReminderHandler({
    async preview(ownerId) { id = ownerId; return summary; },
    async send() { sends++; return summary; },
  });
  const res = response();
  await handler({ user: { id: "actual-owner" }, body: { ownerId: "forged-owner" } } as any, res as any, assert.ifError);
  assert.equal(id, "actual-owner");
  assert.equal(sends, 0);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.equal(res.body, summary);
});

test("HTTP POST forwards only exact body confirmation and authenticated identity; success keeps GET shape", async () => {
  let received: unknown[];
  const handler = prizeReminderHandler({
    async preview() { throw new Error("GET not expected"); },
    async send(...args) { received = args; return { ...summary, status: "completed", canSend: false }; },
  }, true);
  const res = response();
  await handler({
    ...request({ origin: "https://fayaflex.com", host: "fayaflex.com" }),
    is: (type: string) => type === "application/json",
    user: { id: "actual-owner" }, body: { confirmation: "SEND_PRIZE_REMINDER", ownerId: "forged-owner" },
  } as any, res as any, assert.ifError);
  assert.deepEqual(received!, ["actual-owner", "SEND_PRIZE_REMINDER"]);
  assert.equal(res.code, 200);
  assert.deepEqual(Object.keys(res.body as object).sort(), Object.keys(summary).sort());
});

test("authorization/confirmation/production failures use explicit HTTP error statuses", async () => {
  for (const status of [401, 403, 400, 409]) {
    const handler = prizeReminderHandler({
      async preview() { throw new ChallengeError(status, "explicit rejection"); },
      async send() { throw new ChallengeError(status, "explicit rejection"); },
    });
    const res = response();
    await handler({} as any, res as any, assert.ifError);
    assert.equal(res.code, status);
    assert.deepEqual(res.body, { message: "explicit rejection" });
  }
});

test("JSON and exact approved request origin prevent form CSRF and broad CORS lookalikes", async () => {
  let sends = 0;
  const handler = prizeReminderHandler({
    async preview() { return summary; },
    async send() { sends++; return summary; },
  }, true);
  for (const [json, origin, expected] of [
    [false, "https://fayaflex.com", 415],
    [true, "https://fayaflex.com.attacker.invalid", 403],
    [true, "https://attacker.invalid/fayaflex.com", 403],
  ] as const) {
    const res = response();
    await handler({
      ...request({ host: "fayaflex.com", origin }), is: () => json,
      user: { id: "owner" }, body: { confirmation: PRIZE_REMINDER.confirmation },
    } as any, res as any, assert.ifError);
    assert.equal(res.code, expected);
  }
  assert.equal(sends, 0);
  assert.equal(validReminderSendOrigin(request({ host: "fayaflex.com", origin: "https://fayaflex.com" })), true);
  assert.equal(validReminderSendOrigin(request({ host: "preview.replit.app", origin: "https://preview.replit.app" })), true);
  assert.equal(validReminderSendOrigin(request({ host: "ultimatefitnesschallenge.com", origin: "https://ultimatefitnesschallenge.com" })), true);
  assert.equal(validReminderSendOrigin(request({ host: "different.example", origin: "https://ultimatefitnesschallenge.com" })), false);
  assert.equal(validReminderSendOrigin(request({ origin: "capacitor://localhost" })), false);
  assert.equal(validReminderSendOrigin(request({ origin: "capacitor://localhost", authorization: "Bearer test-only" })), false);
  assert.equal(validReminderSendOrigin(request({})), false);
});

test("an authenticated owner cookie plus bogus Bearer syntax never authorizes native/localhost broadcast origins", async () => {
  let sends = 0;
  const handler = prizeReminderHandler({
    async preview() { return summary; },
    async send() { sends++; return summary; },
  }, true);
  for (const origin of ["", "capacitor://localhost", "https://localhost", "http://localhost",
    "https://localhost:5000", "http://127.0.0.1", "http://[::1]"]) {
    const res = response();
    await handler({
      ...request({ host: "fayaflex.com", origin, authorization: "Bearer bogus-ignored-by-cookie-auth" }),
      is: () => true, user: { id: "owner" }, session: { authenticatedOwnerCookie: true },
      body: { confirmation: PRIZE_REMINDER.confirmation },
    } as any, res as any, assert.ifError);
    assert.equal(res.code, 403, origin);
  }
  assert.equal(sends, 0);
});

test("unexpected persistence errors propagate, not disguised as successful send", async () => {
  const error = new Error("database unavailable");
  let nextError: unknown;
  const handler = prizeReminderHandler({ async preview() { throw error; }, async send() { throw error; } });
  const res = response();
  await handler({} as any, res as any, value => { nextError = value; });
  assert.equal(nextError, error);
  assert.equal(res.body, undefined);
});