import { test, expect, type Locator, type Page } from "playwright/test";
import { challenge, details, HERO_NOW, HERO_USER } from "../../client/src/tests/challenge-hero.data";

const accountB = "home-hero-member-b";
const postId = "home-hero-feed-post";

/** Exercise the real / route, AuthProvider, account-keyed challenge hooks, feed,
 * and bottom navigation. Only HTTP is mocked; no injected auth or fixture route. */
async function mockHome(page: Page) {
  const state = {
    userId: HERO_USER, empty: false, listError: false, detailError: false,
    holdList: false, holdDetail: false, setupComplete: true,
    releases: [] as Array<() => void>, detailReads: [] as string[],
    writes: [] as string[],
  };
  await page.clock.setFixedTime(new Date(HERO_NOW));
  await page.addInitScript(ids => {
    for (const id of ids) {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
      localStorage.setItem(`fayaflex_pulse_setup_dismissed_${id}`, "true");
    }
    Object.defineProperty(window, "umami", { value: { track() {} } });
  }, [HERO_USER, accountB]);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const userId = state.userId;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (request.method() !== "GET") {
      state.writes.push(`${request.method()} ${path}`);
      return reply({ message: "Writes are not permitted in this regression" }, 405);
    }
    if (path === "/api/auth/user") return reply({
      id: userId, username: `fixture-${userId}`, firstName: "Lebo",
      lastName: "Mokoena", townId: "fixture-town",
    });
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: state.setupComplete, healthConnected: state.setupComplete,
      teamJoined: state.setupComplete, activeTeammates: state.setupComplete ? 2 : 0,
    });
    if (path === "/api/global-challenges") {
      if (state.holdList) await new Promise<void>(resolve => state.releases.push(resolve));
      return state.listError ? reply({ message: "private challenge failure" }, 503)
        : reply({ challenges: state.empty ? [] : [challenge()], currentUserId: userId, canManage: false });
    }
    if (path === `/api/global-challenges/${challenge().id}`) {
      state.detailReads.push(userId);
      // Capture identity BEFORE delaying to model a late old-account response.
      const detail = userId === HERO_USER ? details() : details({
        entry: { userId, teamId: null },
        individuals: [{ userId, name: "Naledi", calories: 931, rank: 12 }],
      });
      if (state.holdDetail) await new Promise<void>(resolve => state.releases.push(resolve));
      return state.detailError ? reply({ message: "private detail failure" }, 503) : reply(detail);
    }
    if (path === "/api/team-feed") return reply({
      items: [{
        id: postId, type: "post", occurredAt: "2026-10-07T07:30:00.000Z",
        post: {
          id: postId, userId: "feed-teammate", content: "See you at the promenade this evening.",
          createdAt: "2026-10-07T07:30:00.000Z",
          user: { id: "feed-teammate", username: "naledi", firstName: "Naledi", lastName: "Dube" },
          likeCount: 0, commentCount: 0, likedByMe: false,
        },
        reactions: { counts: { strong: 0, fire: 0, clap: 0 }, selection: null },
      }], nextCursor: null,
    });
    if (path === "/api/stakes/active") return reply(null);
    if (path === "/api/workout-share-candidates") return reply({ candidate: null });
    if (path === "/api/feed/top-burner-today") return reply({ userId: null, calories: 0 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    return reply([]);
  });
  return state;
}

async function refresh(page: Page, scope: "list" | "detail" | "auth") {
  await page.evaluate(async scope => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    const key = scope === "auth" ? "/api/auth/user"
      : scope === "list" ? "/api/global-challenges" : "/api/global-challenges/published-challenge";
    await queryClient.invalidateQueries({ queryKey: [key] });
  }, scope);
}
const hero = (page: Page) => page.getByTestId("challenge-hero");
const rank = (page: Page) => page.getByTestId("challenge-hero-rank");

async function feedReady(page: Page) {
  await expect(page.getByRole("heading", { name: "For You", exact: true })).toBeVisible();
  await expect(page.getByTestId("input-compose")).toBeVisible();
  await expect(page.getByTestId(`feed-card-${postId}`)).toContainText("See you at the promenade");
}
async function before(first: Locator, second: Locator) {
  const a = (await first.boundingBox())!;
  const b = (await second.boundingBox())!;
  expect(a.y + a.height).toBeLessThanOrEqual(b.y);
}
async function unoccluded(target: Locator) {
  await expect(target).toBeVisible();
  expect(await target.evaluate(el => {
    const box = el.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return !!hit && (hit === el || el.contains(hit));
  })).toBe(true);
  await target.click({ trial: true });
}

test("real Home orders setup, PulseStrip, hero and ForYou; removes old promo and opens the real challenge", async ({ page }) => {
  const state = await mockHome(page);
  state.setupComplete = false;
  await page.goto("/");
  await feedReady(page);
  await expect(rank(page)).toHaveText("#6");
  await expect(page.getByTestId("challenge-hero-team")).toHaveText("Sea Point Striders");
  await expect(page.getByText("Compete together for team and individual prizes", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: /Global challenges Compete together/ })).toHaveCount(0);
  await before(page.getByTestId("pulse-setup"), page.getByTestId("sync-status-chip"));
  await before(page.getByTestId("card-pulse-team-rank"), hero(page));
  await before(hero(page), page.getByRole("heading", { name: "For You", exact: true }));
  await expect(page.getByTestId("ring-pulse-calories")).toBeVisible();
  const cta = hero(page).getByRole("link", { name: "Leaderboard" });
  await expect(cta).toHaveAttribute("href", "/global-challenges/published-challenge#standings");
  await cta.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/global-challenges\/published-challenge#standings$/);
  await expect(page.getByRole("heading", { name: "Standings", exact: true })).toBeInViewport();
  expect(state.writes).toEqual([]);
});

test("challenge loading, empty and list/detail errors with retry leave the feed and draft usable", async ({ page }) => {
  const state = await mockHome(page);
  state.holdList = true;
  await page.goto("/");
  await feedReady(page);
  await expect(hero(page)).toHaveAttribute("aria-busy", "true");
  await page.getByTestId("input-compose").fill("Keep this unsent update.");
  state.holdList = false;
  state.empty = true;
  for (const release of state.releases.splice(0)) release();
  await expect(hero(page)).toContainText("No published challenges");
  await expect(hero(page).getByRole("link", { name: "Browse challenges" })).toHaveAttribute("href", "/global-challenges");
  await feedReady(page);
  state.empty = false;
  state.listError = true;
  await refresh(page, "list");
  await expect(hero(page)).toContainText("Challenge unavailable");
  await feedReady(page);
  state.listError = false;
  state.detailError = true;
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect.poll(() => state.detailReads.length).toBeGreaterThan(0);
  await expect(hero(page)).toContainText("Challenge unavailable");
  await expect(rank(page)).toHaveCount(0);
  await feedReady(page);
  state.detailError = false;
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(rank(page)).toHaveText("#6");
  await expect(page.getByTestId("input-compose")).toHaveValue("Keep this unsent update.");
  await expect(page.locator("body")).not.toContainText("private challenge failure");
  await expect(page.locator("body")).not.toContainText("private detail failure");
  expect(state.writes).toEqual([]);
});

test("real Home account swap suppresses old cached and late challenge details", async ({ page }) => {
  const state = await mockHome(page);
  await page.goto("/");
  await expect(rank(page)).toHaveText("#6");
  state.holdDetail = true;
  const oldRefresh = refresh(page, "detail");
  await expect.poll(() => state.releases.length).toBe(1);
  state.userId = accountB;
  await refresh(page, "auth");
  await expect.poll(() => state.detailReads.includes(accountB)).toBe(true);
  await expect(hero(page)).toHaveAttribute("aria-busy", "true");
  await expect(rank(page)).toHaveCount(0);
  state.holdDetail = false;
  for (const release of state.releases.splice(0)) release();
  await oldRefresh;
  await expect(rank(page)).toHaveText("#12");
  await expect(page.getByTestId("challenge-hero-team")).toHaveText("Solo entry");
  await expect(hero(page)).not.toContainText("Sea Point Striders");
  await feedReady(page);
  expect(state.writes).toEqual([]);
});

for (const theme of ["light", "dark"]) {
  for (const width of [320, 390]) {
    test(`real Home ${theme} ${width}px preserves layout and unoccluded navigation`, async ({ page }) => {
      const state = await mockHome(page);
      await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(rank(page)).toHaveText("#6");
      await feedReady(page);
      await before(hero(page), page.getByRole("heading", { name: "For You", exact: true }));
      const bounds = (await hero(page).boundingBox())!;
      expect(bounds.height).toBeLessThan(165);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const cta = hero(page).getByRole("link", { name: "Leaderboard" });
      const target = (await cta.boundingBox())!;
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.width).toBeGreaterThanOrEqual(44);
      await unoccluded(cta);
      for (const item of ["home", "leaderboard", "teams", "profile"]) {
        await unoccluded(page.getByTestId(`nav-${item}`));
      }
      await unoccluded(page.getByRole("button", { name: "Log activity", exact: true }));
      await page.screenshot({ path: `/tmp/home-challenge-hero-${theme}-${width}.png`, fullPage: true });
      await page.getByTestId(`feed-card-${postId}`).scrollIntoViewIfNeeded();
      await unoccluded(page.getByTestId("nav-home"));
      await page.getByTestId("nav-home").click();
      await expect(page).toHaveURL(/\/$/);
      expect(state.writes).toEqual([]);
    });
  }
}
