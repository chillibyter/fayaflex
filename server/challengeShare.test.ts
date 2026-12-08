import test from "node:test";
import assert from "node:assert/strict";
import { isShareable, renderChallengeSharePage } from "./challengeShare";

const base = {
  id: "abc", title: "FAYAFLEX SUMMER CHALLENGE", description: "Move together.",
  startDate: "2026-12-15", endDate: "2027-01-02", teamPrizeCents: 200000, individualPrizeCents: 100000, status: "published",
};

test("share page carries link-preview tags with title, dates, prize and image", () => {
  const html = renderChallengeSharePage(base);
  assert.match(html, /<meta property="og:title" content="FAYAFLEX SUMMER CHALLENGE">/);
  assert.match(html, /og:description" content="15 December 2026 – 2 January 2027 · R3,000 in prizes/);
  assert.match(html, /og:image" content="https:\/\/fayaflex\.com\/challenge-share\.jpg"/);
  assert.match(html, /og:url" content="https:\/\/fayaflex\.com\/share\/challenge\/abc"/);
  assert.match(html, /href="\/global-challenges\/abc"/);
  assert.match(html, /href="\/download"/);
});

test("challenge text is HTML-escaped", () => {
  const html = renderChallengeSharePage({ ...base, title: `<script>"x"</script>`, description: "a & b" });
  assert.ok(!html.includes("<script>\"x\""));
  assert.match(html, /&lt;script&gt;&quot;x&quot;/);
  assert.match(html, /a &amp; b/);
});

test("only published or finished challenges can be shared", () => {
  assert.equal(isShareable("published"), true);
  assert.equal(isShareable("finalized"), true);
  assert.equal(isShareable("draft"), false);
  assert.equal(isShareable("cancelled"), false);
});

test("the Summer Challenge shares the promo video with a matching preview image", async () => {
  const { DECEMBER_CHALLENGE_ID } = await import("../shared/decemberChallenge");
  const html = renderChallengeSharePage({ ...base, id: DECEMBER_CHALLENGE_ID });
  assert.match(html, /og:video" content="https:\/\/fayaflex\.com\/summer-challenge\.mp4"/);
  assert.match(html, /og:image" content="https:\/\/fayaflex\.com\/summer-challenge-share\.jpg"/);
  assert.match(html, /<video src="\/summer-challenge\.mp4"/);
  assert.ok(!renderChallengeSharePage(base).includes("og:video"));
});
