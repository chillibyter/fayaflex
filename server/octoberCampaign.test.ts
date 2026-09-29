import test from "node:test";
import assert from "node:assert/strict";
import {
  OCTOBER_CAMPAIGN, assertCampaignConfig, campaignEnabled, campaignWindow, escapeHtml,
  eligibleOctoberRecipient, hashUnsubscribeToken, makeUnsubscribeToken, normalizedEmail, recoveryEligible, renderOctoberEmail, validUnsubscribeToken,
} from "./octoberCampaignDefinition";

test("production enable gate and verified host prevent dev sending", () => {
  assert.equal(campaignEnabled({ NODE_ENV: "development", EMAIL_CAMPAIGNS_ENABLED: "true" }), false);
  assert.equal(campaignEnabled({ NODE_ENV: "production", EMAIL_CAMPAIGNS_ENABLED: "false" }), false);
  assert.equal(campaignEnabled({ NODE_ENV: "production", EMAIL_CAMPAIGNS_ENABLED: "true" }), true);
  assert.throws(() => assertCampaignConfig({ APP_URL: "https://evil.example", ZOHO_EMAIL: "configured", ZOHO_APP_PASSWORD: "configured" }));
  assert.doesNotThrow(() => assertCampaignConfig({ APP_URL: OCTOBER_CAMPAIGN.origin, ZOHO_EMAIL: "configured", ZOHO_APP_PASSWORD: "configured" }));
});

test("due at exact schedule and expires immediately after last allowed second", () => {
  assert.equal(campaignWindow(new Date("2026-09-29T07:59:59.999Z")), "waiting");
  assert.equal(campaignWindow(new Date("2026-09-29T08:00:00Z")), "due");
  assert.equal(campaignWindow(new Date("2026-09-29T21:59:59Z")), "due");
  assert.equal(campaignWindow(new Date("2026-09-29T21:59:59.001Z")), "expired");
});

test("approved template escapes the actual username, embeds CID and replaces the draft footer", () => {
  const token = makeUnsubscribeToken();
  const rendered = renderOctoberEmail(`<img src=x onerror="alert(1)"> O'Reilly &`, token);
  assert.match(rendered.html, /Hi &lt;img src=x onerror=&quot;alert\(1\)&quot;&gt; O&#39;Reilly &amp;,/);
  assert.match(rendered.html, /cid:fayaflex-logo/);
  assert.match(rendered.html, /R2,000 team prize/);
  assert.doesNotMatch(rendered.html, /DRAFT PREVIEW/);
  assert.match(rendered.html, /https:\/\/ultimatefitnesschallenge\.com\/api\/email-campaigns\/unsubscribe\//);
  for (const phrase of [
    "20 active members DURING THE 14 DAYS", "Invite your friends", "Team members also compete individually",
    "Each teammate needs to enter and select the team", "Open Challenges → Global challenges",
    "Choose your team", "Individual only", "Enter challenge", "Manual entries will be audited",
    "upload supporting evidence", "workout screenshot", "App Store:", "Google Play:",
  ]) assert.ok(rendered.text.includes(phrase), `missing plain text phrase: ${phrase}`);
  assert.equal(escapeHtml(`&<>"'`), "&amp;&lt;&gt;&quot;&#39;");
});

test("opaque unsubscribe tokens are random, hashed, and tamper-safe", () => {
  const token = makeUnsubscribeToken(), another = makeUnsubscribeToken();
  assert.ok(validUnsubscribeToken(token));
  assert.notEqual(token, another);
  assert.notEqual(hashUnsubscribeToken(token), token);
  assert.notEqual(hashUnsubscribeToken(token), hashUnsubscribeToken(another));
  assert.equal(validUnsubscribeToken(token.slice(1)), false);
  assert.equal(validUnsubscribeToken("../../../foo"), false);
});

test("normalized email is case-insensitive, trimmed and rejects invalid addresses", () => {
  assert.equal(normalizedEmail("  MEMBER@Example.COM "), "member@example.com");
  assert.equal(normalizedEmail("member@example.com"), "member@example.com");
  assert.equal(normalizedEmail("no-at-sign"), null);
  assert.equal(normalizedEmail("bad address@example.com"), null);
});

test("October exclusions apply to whole email, username, relay and reserved domains", () => {
  for (const [email, username] of [
    ["person@members.org", "TeStAccount"],
    ["conTESTant@members.org", "member"],
    ["person@privaterelay.appleid.com", "member"],
    ["person@EXAMPLE", "member"],
    ["person@sub.test", "member"],
    ["person@sub.invalid", "member"],
    ["person@sub.localhost", "member"],
    ["person@example.com", "member"],
    ["bad..dots@members.org", "member"],
    ["bad.@members.org", "member"],
    ["bad@-members.org", "member"],
    ["bad@members..org", "member"],
    ["bad address@members.org", "member"],
    ["person@members.org\nBcc:other@members.org", "member"],
    [`${"a".repeat(65)}@members.org`, "member"],
  ]) assert.equal(eligibleOctoberRecipient(email, username), false, `${email} / ${username}`);
  assert.equal(eligibleOctoberRecipient(`${"a".repeat(64)}@members.org`, "member"), true);
  assert.equal(eligibleOctoberRecipient(" Member@Members.org ", "real_member"), true);
  assert.equal(eligibleOctoberRecipient("person@otherprivaterelay.appleid.com", "member"), true);
});

test("recovery eligibility excludes legacy rows and edits without changing historical outcomes", () => {
  const row = {
    retry: { status: "blocked" as const, errorCode: "SMTP_BATCH_STOPPED", smtpResponseCode: null,
      claimedAt: null, tokenHash: null },
    delivery: { status: "uncertain" as const, email: "person@members.org", username: "member" },
    account: { email: "person@members.org", username: "member" },
    unsubscribe: null,
  };
  assert.equal(recoveryEligible(row), true);
  assert.equal(recoveryEligible({ ...row, delivery: { ...row.delivery, username: "TEST account" } }), false);
  assert.equal(recoveryEligible({ ...row, account: { ...row.account, username: "test account" } }), false);
  assert.equal(recoveryEligible({ ...row, delivery: { ...row.delivery, email: "person@privaterelay.appleid.com" },
    account: { ...row.account, email: "person@privaterelay.appleid.com" } }), false);
  assert.equal(recoveryEligible({ ...row, retry: { ...row.retry, status: "sent" } }), false);
  assert.equal(recoveryEligible({ ...row, retry: { ...row.retry, status: "uncertain",
    errorCode: "SMTP_EMESSAGE", smtpResponseCode: 550 } }), true);
});