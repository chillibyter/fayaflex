import { test, expect, type Page } from "playwright/test";
import type { MonthlyContribution } from "../../shared/contribution";

const viewer = "contribution-viewer";
const otherViewer = "contribution-other-viewer";
const period = "2026-10";
function monthly(you = 500, total = 1000): MonthlyContribution {
  return {
    period, calories: { total, you }, steps: { total: 24000, you: 6000 },
    workoutDays: { total: 8, you: 3 }, activeDays: { total: 12, you: 4 },
  };
}
function team(id = "team-one", contribution: MonthlyContribution | null = monthly()) {
  return {
    id, name: id === "team-one" ? "Morning Crew" : `Crew ${id}`, ownerId: viewer,
    memberCount: 2, totalCalories: 1000, totalSteps: 24000, totalWorkouts: 8,
    rank: 3, memberAvatars: [], lastMessage: null, inviteCode: `invite-${id}`,
    contribution: contribution as MonthlyContribution | null | undefined,
  };
}
async function mockContributions(page: Page) {
  await page.clock.install({ time: new Date("2026-10-14T12:00:00Z") });
  const state = {
    userId: viewer,
    teams: { [viewer]: [team()], [otherViewer]: [team("team-one", monthly(125))] },
    failTeams: false,
    holdTeams: false,
    releaseTeams: [] as Array<() => void>,
    forbidden: false,
    holdMembership: false,
    releaseMembership: [] as Array<() => void>,
    listReads: [] as string[],
    detailUrls: [] as URL[],
    writes: [] as string[],
  };
  await page.addInitScript(ids => {
    for (const id of ids) {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    }
    Object.defineProperty(window, "umami", { configurable: false, value: { track() {} } });
  }, [viewer, otherViewer]);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (request.method() !== "GET") state.writes.push(`${request.method()} ${path}`);
    if (path === "/api/auth/user") return reply({
      id: state.userId, username: state.userId, firstName: "Alex", lastName: "Vale", townId: "fixture-town",
    });
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2,
    });
    if (path === "/api/teams") {
      const account = state.userId;
      state.listReads.push(account);
      if (state.holdTeams) await new Promise<void>(resolve => state.releaseTeams.push(resolve));
      return state.failTeams ? reply({ message: "private contribution error" }, 503) : reply(state.teams[account] ?? []);
    }
    if (path.startsWith("/api/leaderboard/team/")) {
      state.detailUrls.push(url);
      if (state.holdMembership) await new Promise<void>(resolve => state.releaseMembership.push(resolve));
      return state.forbidden ? reply({ message: "Private membership denied" }, 403) : reply([{
        rank: 1, userId: state.userId, name: "Alex Vale", calories: 500, goalPercentage: 62,
      }]);
    }
    if (path === "/api/leaderboard/teams") return reply([
      { rank: 1, teamId: "team-one", name: "Morning Crew", calories: 100, daysElapsed: 14,
        memberCount: 2, isMember: true, contribution: monthly() },
      { rank: 2, teamId: "other-team", name: "Evening Crew", calories: 89,
        memberCount: 4, isMember: false, contribution: monthly() },
      { rank: 3, teamId: "unknown-team", name: "Weekend Crew", calories: 73,
        memberCount: 3, contribution: monthly() },
    ]);
    if (path === "/api/teams/team-one") return reply({ id: "team-one", name: "Morning Crew", ownerId: viewer });
    if (path.endsWith("/messages")) return reply([]);
    if (path === "/api/stakes/active") return reply(null);
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    if (path === "/api/workout-share-candidates") return reply({ candidate: null });
    if (path === "/api/team-feed") return reply({ items: [], nextCursor: null });
    return reply([]);
  });
  return state;
}
async function invalidate(page: Page, queryKey: unknown[]) {
  await page.evaluate(async queryKey => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    await queryClient.invalidateQueries({ queryKey });
  }, queryKey);
}

test("Teams pairs all four truthful monthly metrics and keeps existing team actions", async ({ page }) => {
  const state = await mockContributions(page);
  await page.goto("/teams");
  const card = page.getByTestId("card-team-team-one");
  await expect(card.getByTestId("contribution-pair")).toHaveCount(4);
  const calories = card.getByRole("group", { name: "Team calories", exact: true });
  await expect(calories.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(calories.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /500 of 1,000.*50%/);
  await expect(calories).toContainText("Your calories: 500");
  await expect(calories.locator("dt")).toContainText(["Team calories", "Your calories:", "Your share of monthly total:"]);
  await expect(card.getByTestId("text-team-calories")).toHaveText("1,000");
  await expect(card).toContainText("October 2026 (2026-10)");
  await expect(card.getByRole("group", { name: "Workout days", exact: true })).toContainText("Your workout days: 3");
  await expect(card.getByRole("group", { name: "Active member-days", exact: true })).toContainText("Your active days: 4");
  await expect(card).not.toContainText("Total workouts");
  await expect(card.locator(".performance-rank")).toHaveText("Rank#3");
  await expect(card.getByRole("link", { name: /Team scorecard.*Morning Crew.*Rank/ })).toHaveAttribute("href", "/teams/team-one");
  await expect(card.getByTestId("link-team-chat-team-one")).toHaveAttribute("href", "/teams/team-one#chat");
  await expect(card.getByTestId("button-victory-wall")).toHaveAttribute("href", "/teams/team-one/victory-wall");
  await card.getByTestId("button-invite-members").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("Invite to Morning Crew");
  await page.keyboard.press("Escape");
  await expect(page.locator("a a")).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("zero is real; null, inconsistent and wrong-period contributions never become fake zero shares", async ({ page }) => {
  const state = await mockContributions(page);
  const zero = monthly(0, 0);
  zero.steps = zero.workoutDays = zero.activeDays = { total: 0, you: 0 };
  const missing = team("missing", null);
  missing.totalCalories = 321;
  const invalid = monthly(1200, 1000);
  const nullTotal = monthly();
  nullTotal.calories = { total: null, you: 500 } as unknown as MonthlyContribution["calories"];
  const previousMonth = { ...monthly(), period: "2026-09" };
  state.teams[viewer] = [
    team("zero", zero), missing, team("invalid", invalid),
    team("null-total", nullTotal), team("previous-month", previousMonth),
    team("large", monthly(4_938_271_605_000, 9_876_543_210_000)),
  ];
  await page.goto("/teams");
  const zeroPair = page.getByTestId("card-team-zero").getByRole("group", { name: "Team calories", exact: true });
  await expect(zeroPair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(zeroPair).toContainText("0%");
  await expect(zeroPair).toContainText("Start logging to contribute.");
  for (const id of ["missing", "invalid", "null-total", "previous-month"]) {
    const pair = page.getByTestId(`card-team-${id}`).getByRole("group", { name: "Team calories", exact: true });
    await expect(pair.getByRole("progressbar")).toHaveCount(0);
    await expect(pair).toContainText("Your contribution unavailable");
    await expect(pair).not.toContainText("0%");
  }
  await expect(page.getByTestId("card-team-missing").getByTestId("text-team-calories")).toHaveText("321");
  await expect(page.getByTestId("card-team-null-total").getByTestId("text-team-calories")).toHaveText("Unavailable");
  const large = page.getByTestId("card-team-large").getByRole("group", { name: "Team calories", exact: true });
  await expect(large).toContainText("9,876,543,210,000");
  await expect(large.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
});

test("global leaderboard keeps daily average 100 separate from a 500 of 1000 monthly share", async ({ page }) => {
  await mockContributions(page);
  await page.goto("/leaderboard");
  const member = page.getByTestId("card-team-1");
  await expect(member.getByTestId("text-team-score-1")).toHaveText("100");
  await expect(member).toContainText("cal/day per member");
  const pair = member.getByTestId("contribution-pair");
  await expect(pair).toHaveClass(/ff-contribution--compact/);
  await expect(pair).toContainText("Your calories: 500 of 1,000");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(pair).toHaveClass(/ff-contribution--dense/);
  await expect(pair).not.toContainText("Share of monthly total");
  await expect(pair).not.toContainText("500%");
  await expect(pair).not.toContainText("October 2026 (2026-10)");
  await expect(page.getByTestId("card-team-2").getByTestId("contribution-pair")).toHaveCount(0);
  await expect(page.getByTestId("card-team-3").getByTestId("contribution-pair")).toHaveCount(0);
});

test("team detail waits for membership confirmation then maps the matching team from the real own-teams API", async ({ page }) => {
  const state = await mockContributions(page);
  state.teams[viewer].unshift(team("different-team", monthly(777, 777)));
  state.holdMembership = true;
  await page.goto("/teams/team-one");
  await expect.poll(() => state.releaseMembership.length).toBeGreaterThan(0);
  await expect(page.getByTestId("team-detail-contributions")).toHaveCount(0);
  expect(state.listReads).toEqual([]);
  state.holdMembership = false;
  for (const release of state.releaseMembership.splice(0)) release();
  const section = page.getByTestId("team-detail-contributions");
  await expect(section.getByTestId("contribution-pair")).toHaveCount(4);
  await expect(section.getByRole("group", { name: "Team calories", exact: true }).getByRole("progressbar"))
    .toHaveAttribute("aria-valuenow", "50");
  await expect(section).toContainText("October 2026 (2026-10)");
  expect(state.listReads).toContain(viewer);
  expect(state.detailUrls[0].searchParams.get("month")).toBe("10");
  expect(state.detailUrls[0].searchParams.get("year")).toBe("2026");
});

test("detail error/retry and wrong-month states never reuse a stale personal share or flash through a 403", async ({ page }) => {
  const state = await mockContributions(page);
  state.failTeams = true;
  await page.goto("/teams/team-one");
  const section = page.getByTestId("team-detail-contributions");
  await expect(section.getByRole("status")).toContainText("could not be loaded");
  await expect(section.getByRole("progressbar")).toHaveCount(0);
  state.failTeams = false;
  await section.getByRole("button", { name: "Retry contribution" }).click();
  await expect(section.getByRole("progressbar")).toHaveCount(4);
  state.teams[viewer][0].contribution!.period = "2026-09";
  await invalidate(page, ["/api/teams", "monthly-contribution", viewer, period]);
  await expect(section).toContainText("Your contribution unavailable for this month.");
  await expect(section.getByRole("progressbar")).toHaveCount(0);
  state.teams[viewer][0].contribution!.period = period;
  await invalidate(page, ["/api/teams", "monthly-contribution", viewer, period]);
  await expect(section.getByRole("progressbar")).toHaveCount(4);
  state.holdMembership = true;
  state.forbidden = true;
  const refresh = invalidate(page, ["/api/leaderboard/team"]);
  await expect.poll(() => state.releaseMembership.length).toBeGreaterThan(0);
  await expect(section).toHaveCount(0);
  state.holdMembership = false;
  for (const release of state.releaseMembership.splice(0)) release();
  await refresh;
  await expect(page.getByRole("heading", { name: "Team Members Only" })).toBeVisible();
  await expect(section).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("private contribution error");
});

test("account-keyed verification protects personal shares even when the global leaderboard still has another account's row", async ({ page }) => {
  const state = await mockContributions(page);
  await page.goto("/leaderboard");
  const row = page.getByTestId("card-team-1");
  await expect(row.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  state.userId = otherViewer;
  state.holdTeams = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releaseTeams.length).toBeGreaterThan(0);
  await expect(row.getByTestId("contribution-pair")).toHaveCount(0);
  state.holdTeams = false;
  for (const release of state.releaseTeams.splice(0)) release();
  await expect(row.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "12.5");
  await expect(row).toContainText("Your calories: 125 of 1,000");
  await row.click();
  await expect(page).toHaveURL(/\/teams\/team-one$/);
  const detail = page.getByTestId("team-detail-contributions");
  await expect(detail.getByRole("group", { name: "Team calories", exact: true }).getByRole("progressbar"))
    .toHaveAttribute("aria-valuenow", "12.5");
  // Account A has a cached own-team contribution, but a fresh 403 must hide it.
  state.userId = viewer;
  state.forbidden = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect(page.getByRole("heading", { name: "Team Members Only" })).toBeVisible();
  await expect(detail).toHaveCount(0);
});

test("large pairs wrap inside 320/390px cards in both themes with screenshot artifacts", async ({ page }) => {
  const state = await mockContributions(page);
  state.teams[viewer] = [team("team-one", monthly(4_938_271_605_000, 9_876_543_210_000))];
  await page.goto("/teams");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => localStorage.setItem("fayaflex_theme", theme), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const card = page.getByTestId("card-team-team-one");
    await expect(card.getByRole("group", { name: "Team calories", exact: true }).getByRole("progressbar"))
      .toHaveAttribute("aria-valuenow", "50");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      for (const pair of await card.getByTestId("contribution-pair").all()) {
        const bounds = await pair.boundingBox();
        expect(bounds!.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
        expect(await pair.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
      await page.screenshot({
        path: width === 390 ? `/tmp/contribution-${theme}.png` : `/tmp/contribution-${theme}-320.png`,
      });
    }
  }
});
