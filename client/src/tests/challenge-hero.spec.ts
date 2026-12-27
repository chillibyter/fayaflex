import { test, expect, type Page } from "playwright/test";
import type { Challenge, GlobalChallengeDetails } from "../../../shared/globalChallenge";
import { challenge, details, HERO_NOW, HERO_USER } from "./challenge-hero.data";

type Fixture = {
  refreshAuth(): Promise<void>; refreshList(): Promise<void>;
  refreshDetail(): Promise<void>; unmount(): void;
};
async function fixtureAction(page: Page, name: keyof Fixture) {
  await page.evaluate(async action => {
    await (window as unknown as { heroFixture: Fixture }).heroFixture[action]();
  }, name);
}
async function mount(page: Page, initial: GlobalChallengeDetails = details()) {
  const state = {
    userId: HERO_USER, list: [initial.challenge] as Challenge[], detail: initial,
    listError: false, detailError: false, authError: false, holdDetail: false,
    holdList: false, claimedUser: "", writes: [] as string[],
  };
  await page.clock.install({ time: new Date(HERO_NOW) });
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (request.method() !== "GET") state.writes.push(`${request.method()} ${path}`);
    if (path === "/api/auth/user") return state.authError ? reply({ message: "Unavailable" }, 503)
      : reply({ id: state.userId, username: state.userId, firstName: "Lebo" });
    if (path === "/api/global-challenges") {
      if (state.holdList) await new Promise(resolve => setTimeout(resolve, 650));
      return state.listError ? reply({ message: "Unavailable" }, 503)
        : reply({ challenges: state.list, canManage: false, currentUserId: state.claimedUser || state.userId });
    }
    if (path.startsWith("/api/global-challenges/")) {
      if (state.holdDetail) await new Promise(resolve => setTimeout(resolve, 650));
      return state.detailError ? reply({ message: "Unavailable" }, 503) : reply(state.detail);
    }
    return reply([]);
  });
  // Intercept an existing document request; no app route, Home edit or auth bypass.
  await page.route(url => url.pathname === "/", route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html data-theme="light"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body>
      <script type="module">
        import RefreshRuntime from "/@react-refresh";
        RefreshRuntime.injectIntoGlobalHook(window);
        window.$RefreshReg$ = () => {};
        window.$RefreshSig$ = () => (type) => type;
        window.__vite_plugin_react_preamble_installed__ = true;
        await import("/src/tests/challenge-hero.fixture.tsx");
      </script></body></html>`,
  }));
  return state;
}
const hero = (page: Page) => page.getByTestId("challenge-hero");
const rank = (page: Page) => page.getByTestId("challenge-hero-rank");
const team = (page: Page) => page.getByTestId("challenge-hero-team");

test("live card uses actual individual rank and registered team; CTA navigates without entry writes", async ({ page }) => {
  const state = await mount(page);
  await page.goto("/");
  await expect(hero(page)).toContainText("Live challenge");
  await expect(rank(page)).toHaveText("#6");
  await expect(team(page)).toHaveText("Sea Point Striders");
  await expect(hero(page)).toContainText("Individual rank");
  await expect(hero(page)).not.toContainText("cal/day");
  const cta = hero(page).getByRole("link", { name: "Leaderboard" });
  await expect(cta).toHaveAttribute("href", "/global-challenges/published-challenge#standings");
  await cta.click();
  await expect(page).toHaveURL(/\/global-challenges\/published-challenge#standings$/);
  expect(state.writes).toEqual([]);
});

test("upcoming, no-entry, solo, missing rows, ended and final states are truthful", async ({ page }) => {
  const state = await mount(page);
  await page.goto("/");
  await expect(rank(page)).toHaveText("#6");
  async function update(next: GlobalChallengeDetails) {
    state.detail = next;
    await fixtureAction(page, "refreshDetail");
  }
  await update(details({ entry: null }));
  await expect(rank(page)).toHaveText("Not entered");
  await expect(team(page)).toHaveText("Not entered");
  await expect(hero(page).getByRole("link", { name: "View challenge" })).toBeVisible();
  await expect(hero(page).getByRole("link", { name: "All challenges" })).toHaveAttribute("href", "/global-challenges");
  await expect(hero(page).getByRole("link", { name: "Leaderboard" })).toHaveAttribute("href", /#standings$/);
  await update(details({ entry: { userId: HERO_USER, teamId: null } }));
  await expect(team(page)).toHaveText("Solo entry");
  await update(details({ individuals: [], teams: [] }));
  await expect(rank(page)).toHaveText("Unavailable");
  await expect(team(page)).toHaveText("Unavailable");
  await update(details({ challenge: challenge({ startDate: "2026-11-01", endDate: "2026-11-14", phase: "upcoming" }) }));
  await expect(hero(page)).toContainText("Starts in");
  await expect(rank(page)).toHaveText("Not started");
  await update(details({ challenge: challenge({ startDate: "2026-09-01", endDate: "2026-09-14", phase: "ended" }) }));
  await expect(hero(page)).toContainText("Awaiting results");
  await expect(hero(page)).toContainText("provisional");
  const final = challenge({ status: "finalized", phase: "finalized" });
  await update(details({ challenge: final }));
  await expect(rank(page)).toHaveText("Unavailable");
  await expect(team(page)).toHaveText("Unavailable");
  await expect(hero(page)).toContainText("No live standings are shown");
  final.results = {
    individuals: [{ userId: HERO_USER, name: "Lebo", calories: 1712, rank: 9 }],
    teams: [{ teamId: "registered-team", name: "Frozen registered name", rank: 4, calories: 6800, averageCalories: 1700, memberCount: 4 }],
    entriesCount: 17, finalizedAt: "2026-10-16T09:00:00Z",
    individualPrize: { winnerIds: [], prizeCents: 35000, shareCents: 0, remainderCents: 35000 },
    teamPrize: { winnerIds: [], prizeCents: 120000, shareCents: 0, remainderCents: 120000 },
  };
  await update(details({ challenge: final }));
  await expect(rank(page)).toHaveText("#9");
  await expect(team(page)).toHaveText("Frozen registered name");
  await expect(hero(page).getByRole("link", { name: "View results" })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("loading skeleton, empty, list/detail errors suppress cache and retry recovers", async ({ page }) => {
  const state = await mount(page);
  state.holdList = true;
  await page.goto("/");
  await expect(hero(page)).toHaveAttribute("aria-busy", "true");
  await expect(hero(page).locator(".ff-challenge__skeleton")).toHaveCount(2);
  await expect(rank(page)).toHaveText("#6");
  state.holdList = false;
  state.detailError = true;
  await fixtureAction(page, "refreshDetail");
  await expect(hero(page)).toContainText("Challenge unavailable");
  await expect(rank(page)).toHaveCount(0);
  state.detailError = false;
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(rank(page)).toHaveText("#6");
  state.listError = true;
  await fixtureAction(page, "refreshList");
  await expect(rank(page)).toHaveCount(0);
  state.listError = false;
  state.list = [challenge({ status: "draft" }), challenge({ status: "cancelled" })];
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(hero(page)).toContainText("No published challenges");
  await expect(hero(page).getByRole("link", { name: "Browse challenges" })).toHaveAttribute("href", "/global-challenges");
  expect(state.writes).toEqual([]);
});

test("account swap, stale mismatched entry/list and auth failure never expose cached account data", async ({ page }) => {
  const state = await mount(page);
  await page.goto("/");
  await expect(rank(page)).toHaveText("#6");
  state.userId = "hero-member-b";
  state.holdDetail = true;
  await fixtureAction(page, "refreshAuth");
  await expect(rank(page)).toHaveCount(0);
  await expect(hero(page)).toContainText("Challenge unavailable");
  state.holdDetail = false;
  state.detail = details({ entry: { userId: state.userId, teamId: null }, individuals: [{ userId: state.userId, name: "Zola", calories: 921, rank: 11 }] });
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(rank(page)).toHaveText("#11");
  await expect(team(page)).toHaveText("Solo entry");
  state.claimedUser = HERO_USER;
  await fixtureAction(page, "refreshList");
  await expect(rank(page)).toHaveCount(0);
  state.claimedUser = "";
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(rank(page)).toHaveText("#11");
  state.authError = true;
  await fixtureAction(page, "refreshAuth");
  await expect(rank(page)).toHaveCount(0);
  state.authError = false;
  await hero(page).getByRole("button", { name: "Try again" }).click();
  await expect(rank(page)).toHaveText("#11");
  expect(state.writes).toEqual([]);
});

test("clock crosses stale upcoming/start and inclusive end; foreground refresh and unmount cleanup", async ({ page }) => {
  const next = challenge({ startDate: "2026-10-08", endDate: "2026-10-08", phase: "upcoming" });
  await mount(page, details({ challenge: next }));
  await page.clock.setSystemTime(new Date("2026-10-07T21:59:59Z"));
  await page.goto("/");
  await expect(hero(page)).toContainText("Starts in");
  await page.clock.runFor(1001);
  await expect(hero(page)).toContainText("Live challenge");
  await expect(hero(page)).toContainText("Time left");
  await page.clock.setSystemTime(new Date("2026-10-08T21:59:59Z"));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByTestId("challenge-hero-clock")).toHaveText("1m");
  await page.clock.runFor(1001);
  await expect(hero(page)).toContainText("Awaiting results");
  await expect(page.getByTestId("challenge-hero-clock")).toHaveCount(0);
  await fixtureAction(page, "unmount");
  await page.clock.runFor(60_001);
  await expect(hero(page)).toHaveCount(0);
});

test("both supplied themes fit long names at 320/390; reduced motion, keyboard and 44px targets", async ({ page }) => {
  const state = await mount(page, details({
    challenge: challenge({ title: "OctoberMovementTogetherWithAnExtraordinarilyLongUnbrokenTitleForEveryone" }),
    teams: [{ ...details().teams[0], name: "SeaPointStridersWithAnExtraordinarilyLongRegisteredTeamName" }],
  }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(rank(page)).toHaveText("#6");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(value => document.documentElement.dataset.theme = value, theme);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = (await hero(page).boundingBox())!;
      expect(bounds.height).toBeLessThan(165);
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const cta = hero(page).getByRole("link", { name: "Leaderboard" });
      const target = (await cta.boundingBox())!;
      expect(target.height).toBeGreaterThanOrEqual(44);
      expect(target.width).toBeGreaterThanOrEqual(44);
      await cta.focus();
      await expect(cta).toBeFocused();
      const styling = await hero(page).evaluate(el => ({
        background: getComputedStyle(el.querySelector(".ff-challenge__icon")!).backgroundImage,
        animation: getComputedStyle(el).animationName,
      }));
      expect(styling.background).toContain(theme === "light" ? "rgb(255, 107, 31)" : "rgb(255, 122, 58)");
      expect(styling.animation).toBe("none");
      await page.screenshot({ path: `/tmp/challenge-hero-${theme}-${width}.png` });
    }
  }
  state.detailError = true;
  await fixtureAction(page, "refreshDetail");
  const retry = (await hero(page).getByRole("button", { name: "Try again" }).boundingBox())!;
  expect(retry.height).toBeGreaterThanOrEqual(44);
  expect(retry.width).toBeGreaterThanOrEqual(44);
  expect(state.writes).toEqual([]);
});
