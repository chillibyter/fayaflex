import test from "node:test";
import assert from "node:assert/strict";
import { campaignWindow } from "./octoberCampaignDefinition";
import { DEFAULT_NOTIFICATION_PREFS } from "../shared/schema";
import { OCTOBER_PUSH, eligibleNativeRecipient, octoberPushPayload, pushCampaignEnabled, validOctoberChallenge } from "./octoberPushCampaign";

test("only explicitly enabled production campaign can dispatch in its one-day window", () => {
  assert.equal(pushCampaignEnabled({ NODE_ENV: "development", CHALLENGE_PUSH_CAMPAIGN_ENABLED: "true" }), false);
  assert.equal(pushCampaignEnabled({ NODE_ENV: "production" }), false);
  assert.equal(pushCampaignEnabled({ NODE_ENV: "production", CHALLENGE_PUSH_CAMPAIGN_ENABLED: "true" }), true);
  assert.equal(campaignWindow(new Date("2026-09-29T07:59:59Z"), OCTOBER_PUSH.scheduledAt, OCTOBER_PUSH.expiresAt), "waiting");
  assert.equal(campaignWindow(new Date("2026-09-29T08:00:00Z"), OCTOBER_PUSH.scheduledAt, OCTOBER_PUSH.expiresAt), "due");
  assert.equal(campaignWindow(new Date("2026-09-29T22:00:00Z"), OCTOBER_PUSH.scheduledAt, OCTOBER_PUSH.expiresAt), "expired");
});

test("registered native device plus preference is required, and published October dates match", () => {
  assert.equal(eligibleNativeRecipient(null, 0), false);
  assert.equal(eligibleNativeRecipient(null, 1), true);
  assert.equal(eligibleNativeRecipient({ ...DEFAULT_NOTIFICATION_PREFS, challengeAnnouncement: false }, 3), false);
  assert.equal(validOctoberChallenge({ status: "draft", startDate: "2026-10-01", endDate: "2026-10-14" }), false);
  assert.equal(validOctoberChallenge({ status: "published", startDate: "2026-11-01", endDate: "2026-11-14" }), false);
  assert.equal(validOctoberChallenge({ status: "published", startDate: "2026-10-01", endDate: "2026-10-14" }), true);
});

test("native route leads to exact published challenge and copy makes no guaranteed prize promise", () => {
  assert.equal(octoberPushPayload.url, `/global-challenges/${OCTOBER_PUSH.challengeId}`);
  assert.equal(octoberPushPayload.data?.challengeId, OCTOBER_PUSH.challengeId);
  assert.equal(octoberPushPayload.title, "Join the October challenge");
  assert.match(octoberPushPayload.body, /Teams or individuals welcome/);
  assert.match(octoberPushPayload.body, /Invite friends.*20 active members unlock prizes/);
});