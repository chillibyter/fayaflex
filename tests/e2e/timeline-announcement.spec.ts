import { expect, test, type Page } from "playwright/test";
import { TIMELINE_ANNOUNCEMENT, SUMMER_CHALLENGE_ANNOUNCEMENT, summerChallengeCaption } from "../../shared/timelineAnnouncement";

const caption = "Keep your watch charged. Keep moving!\n\nKeep your smartwatch charged and log or sync your calories daily in FayaFlex to stay in the running for the prize. Invite your friends to join and record qualifying activity—20 qualifying participants are needed to unlock the prize!";
async function setup(page: Page, owner = true) {
  const state = { posts: 0, reads: 0, posted: false, fail: false, summerPosts: 0 };
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_timeline-test", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_timeline-test", "true");
    localStorage.setItem("fayaflex_activation_deferred_timeline-test", "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path === "/api/auth/user") body = { id: "timeline-test", username: "timeline-test", firstName: "Test", townId: "town", isPlatformOwner: owner };
    if (path === "/api/activities") body = [{ id: "existing", date: "2026-10-03", calories: 100 }];
    if (path === "/api/global-challenges") body = { challenges: [], currentUserId: "timeline-test", canManage: owner };
    if (path.includes("campaigns")) return route.fulfill({ status: 503, json: { message: "Unavailable in this test" } });
    if (path === "/api/feed/announcements/summer-challenge") {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({ confirmation: SUMMER_CHALLENGE_ANNOUNCEMENT.confirmation });
        state.summerPosts++;
      }
      body = { posted: state.summerPosts > 0, postId: state.summerPosts ? SUMMER_CHALLENGE_ANNOUNCEMENT.postId : null, postedAt: null, caption: summerChallengeCaption, imageUrl: SUMMER_CHALLENGE_ANNOUNCEMENT.imagePath };
    }
    if (path === "/api/feed/announcements/prize-reminder") {
      if (route.request().method() === "POST") {
        state.posts++;
        expect(route.request().postDataJSON()).toEqual({ confirmation: TIMELINE_ANNOUNCEMENT.confirmation });
        if (state.fail) return route.abort("failed");
        state.posted = true;
      } else { state.reads++; }
      body = { posted: state.posted, postId: state.posted ? TIMELINE_ANNOUNCEMENT.postId : null, postedAt: null, caption, imageUrl: TIMELINE_ANNOUNCEMENT.imagePath };
    }
    await route.fulfill({ json: body });
  });
  return state;
}
test("owner previews the exact banner and caption, confirms once, and reload cannot duplicate", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/global-challenges");
  const card = page.getByTestId("timeline-announcement");
  await expect(card.getByText(caption)).toBeVisible();
  const image = card.getByRole("img");
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
  expect(state.posts).toBe(0);
  await card.getByRole("button", { name: "Review timeline post" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
  expect(state.posts).toBe(0);
  await card.getByRole("button", { name: "Review timeline post" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Post to everyone's timeline", exact: true }).click();
  await expect(card.getByText("Posted to everyone's timeline. No duplicate will be created.")).toBeVisible();
  await page.reload();
  await expect(card.getByRole("button", { name: "Review timeline post" })).toHaveCount(0);
  expect(state.posts).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/timeline-announcement-mobile.png" });
});
test("ordinary members never query announcement controls", async ({ page }) => {
  const state = await setup(page, false);
  await page.goto("/global-challenges");
  await expect(page.getByRole("heading", { name: "Global challenges" })).toBeVisible();
  await expect(page.getByTestId("timeline-announcement")).toHaveCount(0);
  expect(state.reads).toBe(0);
});
test("owner normal view hides announcement controls without sending", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/global-challenges");
  await expect(page.getByTestId("timeline-announcement")).toBeVisible();
  await page.getByRole("button", { name: "Normal view", exact: true }).click();
  await expect(page.getByTestId("timeline-announcement")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Global challenges" })).toBeVisible();
  const reads = state.reads;
  await expect(page.getByTestId("timeline-announcement")).toHaveCount(0);
  expect(state.posts).toBe(0);
  expect(state.reads).toBe(reads);
});
test("uncertain post outcome blocks automatic retry and prompts a status check", async ({ page }) => {
  const state = await setup(page);
  state.fail = true;
  await page.goto("/global-challenges");
  const card = page.getByTestId("timeline-announcement");
  await card.getByRole("button", { name: "Review timeline post" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Post to everyone's timeline", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Post to everyone's timeline", exact: true })).toBeDisabled();
  expect(state.posts).toBe(1);
  await page.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
  state.posted = true;
  await card.getByRole("button", { name: "Refresh announcement status" }).click();
  await expect(card.getByText("Posted to everyone's timeline. No duplicate will be created.")).toBeVisible();
  expect(state.posts).toBe(1);
});
test("owner previews the Summer Challenge video and posts it once", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/global-challenges");
  const card = page.getByTestId("summer-announcement");
  await expect(card.locator("video")).toHaveAttribute("src", SUMMER_CHALLENGE_ANNOUNCEMENT.imagePath);
  await expect(card).toContainText("The FayaFlex Summer Challenge is here!");
  expect(state.summerPosts).toBe(0);
  await card.getByRole("button", { name: "Review timeline post" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("video")).toBeVisible();
  await dialog.getByRole("button", { name: "Post to everyone's timeline", exact: true }).click();
  await expect(card.getByText("Posted to everyone's timeline. No duplicate will be created.")).toBeVisible();
  expect(state.summerPosts).toBe(1);
});
