import { test, expect, type Page } from "playwright/test";
import type { TeamFeedItem } from "../../shared/teamEvents";

const viewer = { id: "personal-viewer", username: "viewer", firstName: "Alex", lastName: "Vale", townId: "town" };

function post(id: string, userId: string, firstName: string, content: string): TeamFeedItem {
  const occurredAt = "2026-10-14T11:00:00Z";
  return {
    type: "post", id, occurredAt,
    post: { id, userId, content, createdAt: occurredAt,
      user: { id: userId, username: firstName.toLowerCase(), firstName, lastName: "T" },
      likeCount: 0, commentCount: 0, likedByMe: false },
    reactions: { counts: { strong: 0, fire: 0, clap: 0 }, selection: null },
  };
}

async function mockApi(page: Page) {
  const feedUrls: URL[] = [];
  await page.addInitScript(id => {
    for (const key of ["onboarding_seen", "profile_gate_complete", "activation_deferred"]) {
      localStorage.setItem(`fayaflex_${key}_${id}`, "true");
    }
  }, viewer.id);
  await page.route("**/api/**", async route => {
    const url = new URL(route.request().url());
    const reply = (body: unknown, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/auth/user") return reply(viewer);
    if (url.pathname === "/api/team-feed") {
      feedUrls.push(url);
      const author = url.searchParams.get("author");
      if (author === "stranger") return reply({ message: "Posts are only visible to teammates" }, 403);
      if (author === viewer.id) return reply({ items: [post("mine-1", viewer.id, "Alex", "My own run")], nextCursor: null });
      if (author === "mate") return reply({ items: [post("mate-1", "mate", "Rhea", "Rhea's swim")], nextCursor: null });
      return reply({ items: [post("mine-1", viewer.id, "Alex", "My own run"), post("mate-1", "mate", "Rhea", "Rhea's swim")], nextCursor: null });
    }
    if (url.pathname.endsWith("/comparison-stats")) return reply({ message: "not in fixture" }, 404);
    if (url.pathname === "/api/users/mate/profile") return reply({ id: "mate", firstName: "Rhea", lastName: "T", username: "rhea" });
    if (url.pathname === "/api/users/stranger/profile") return reply({ id: "stranger", firstName: "Sam", lastName: "S", username: "sam" });
    return reply([]);
  });
  return feedUrls;
}

test("feed switches between everyone and only my posts, and remembers the choice", async ({ page }) => {
  const feedUrls = await mockApi(page);
  await page.goto("/feed");
  const feed = page.getByTestId("team-feed");
  await expect(feed).toContainText("Rhea's swim");
  await page.getByTestId("tab-feed-mine").click();
  const mine = page.getByTestId("personal-feed");
  await expect(mine).toContainText("My own run");
  await expect(mine).not.toContainText("Rhea's swim");
  expect(feedUrls.at(-1)!.searchParams.get("author")).toBe(viewer.id);
  await page.reload();
  await expect(page.getByTestId("tab-feed-mine")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("personal-feed")).toContainText("My own run");
});

test("teammate profile shows their posts; non-teammate profile stays private", async ({ page }) => {
  await mockApi(page);
  await page.goto("/users/mate/profile");
  const section = page.getByTestId("section-user-posts");
  await expect(section).toContainText("Rhea's posts");
  await expect(section).toContainText("Rhea's swim");
  await page.goto("/users/stranger/profile");
  await expect(page.getByTestId("personal-feed-private")).toContainText("only visible to teammates");
});

test("the official Summer Challenge post plays its video in the feed", async ({ page }) => {
  const summer = post("faya-summer-2026-challenge", "fayaflex-official", "FayaFlex", "The FayaFlex Summer Challenge is here!");
  summer.type === "post" && Object.assign(summer.post, { imageUrl: "http://localhost:5000/summer-challenge.mp4", isOfficial: true });
  await mockApi(page);
  await page.route("**/api/team-feed**", route => route.fulfill({
    contentType: "application/json", body: JSON.stringify({ items: [summer], nextCursor: null }),
  }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/feed");
  const video = page.getByTestId("video-feed-faya-summer-2026-challenge");
  await expect(video).toBeVisible();
  await expect(video).toHaveAttribute("poster", "/summer-challenge-poster.jpg");
  await expect(page.getByTestId("img-feed-faya-summer-2026-challenge")).toHaveCount(0);
  await expect.poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState)).toBeGreaterThan(0);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await video.scrollIntoViewIfNeeded();
    await page.waitForTimeout(500);
    await page.screenshot({ path: `generated-artifacts/summer-feed-post-${theme}.png` });
  }
});
