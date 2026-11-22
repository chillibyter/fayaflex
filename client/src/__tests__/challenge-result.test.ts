import { test, expect, type Page } from "playwright/test";
import type { GlobalChallengeDetails } from "../../../shared/globalChallenge";

const challengeId = "task28-closed";
const userA = "result-viewer";
const userB = "other-result-viewer";
const teamId = "registered-team";
function fixture(userId = userA): GlobalChallengeDetails {
  return {
    challenge: {
      id: challengeId, title: "Fourteen days together", description: "Recorded progress, together.",
      startDate: "2026-10-01", endDate: "2026-10-14", registrationCutoffDate: null,
      timezone: "Africa/Johannesburg", teamPrizeCents: 9999900, individualPrizeCents: 8888800,
      status: "finalized", phase: "finalized", createdBy: "fixture-owner",
      createdAt: "2026-09-01T12:00:00Z", finalizedAt: "2026-10-15T12:00:00Z",
      results: {
        entriesCount: 7, finalizedAt: "2026-10-15T12:00:00Z",
        individuals: [
          { userId, name: userId === userA ? "Mila Ndlovu" : "Sana Patel", calories: userId === userA ? 640 : 280, rank: 2 },
          { userId: "rank-one-not-winner", name: "Lebo Mokoena", calories: 920, rank: 1 },
          { userId: "tied-winner", name: "Nandi Jacobs", calories: 640, rank: 2 },
        ],
        teams: [
          { teamId, name: "Dawn Collective", calories: 1600, averageCalories: 400, memberCount: 4, rank: 1 },
          { teamId: "other-team", name: "Coastal Striders", calories: 1200, averageCalories: 400, memberCount: 3, rank: 1 },
        ],
        teamPrize: { winnerIds: [teamId, "other-team"], prizeCents: 18001, shareCents: 9000, remainderCents: 1 },
        individualPrize: { winnerIds: [userId, "tied-winner"], prizeCents: 9000, shareCents: 4500, remainderCents: 0 },
        prizeEligibility: { requiredMembers: 0, qualifyingMembers: 5, eligible: true },
      },
    },
    entry: { userId, teamId },
    individuals: [{ userId, name: "LIVE NAME MUST NOT APPEAR", calories: 999999, rank: 1 }],
    teams: [{ teamId, name: "LIVE TEAM MUST NOT APPEAR", calories: 999999, averageCalories: 999999, memberCount: 999, rank: 1 }],
    entriesCount: 999,
    rules: ["Only eligible calories within the challenge dates count.", "Team averages include every registered entrant, including zero scorers."],
    prizeEligibility: { requiredMembers: 999, qualifyingMembers: 999, eligible: false },
  };
}

async function install(page: Page) {
  const state = {
    account: userA, owner: false, error: 0, authError: false, hold: false,
    details: { [userA]: fixture(userA), [userB]: fixture(userB) },
    releases: [] as Array<() => void>, writes: [] as string[], reads: [] as string[],
  };
  await page.addInitScript(ids => {
    ids.forEach(id => {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    });
    Object.defineProperty(window, "umami", { value: { track() {} } });
  }, [userA, userB]);
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (route.request().method() !== "GET") {
      state.writes.push(path);
      return reply({ message: "Fixture rejects every write" }, 405);
    }
    state.reads.push(path);
    const account = state.account;
    if (path === "/api/auth/user") return state.authError ? reply({ message: "private auth error" }, 503) : reply({
      id: account, username: account, firstName: "Mila", lastName: "Ndlovu", townId: "fixture-town",
    });
    if (path === "/api/global-challenges") return reply({
      currentUserId: account, canManage: state.owner, challenges: [state.details[account].challenge],
    });
    if (path === `/api/global-challenges/${challengeId}`) {
      if (state.hold) await new Promise<void>(resolve => state.releases.push(resolve));
      return state.error ? reply({ message: "private detail error" }, state.error) : reply(state.details[account]);
    }
    if (path === "/api/activation/progress") return reply({
      healthConnected: true, teamJoined: true, hasMeaningfulActivity: true, activeTeammates: 2,
    });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    return reply([]);
  });
  return state;
}
async function invalidate(page: Page, queryKey: unknown[], wait = true) {
  await page.evaluate(async ({ queryKey, wait }) => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    const pending = queryClient.invalidateQueries({ queryKey });
    if (wait) await pending;
  }, { queryKey, wait });
}
const screen = (page: Page) => page.getByTestId("challenge-result-screen");
const own = (page: Page) => page.getByTestId("challenge-entry-journey");
const individualAward = (page: Page) => page.getByTestId("result-individualPrize");
const teamAward = (page: Page) => page.getByTestId("result-teamPrize");

test("real finalized detail uses only frozen window, counts, ranks, allocations and stored winner IDs", async ({ page }) => {
  const state = await install(page);
  // Route by status, not by the derived phase.
  state.details[userA].challenge.phase = "ended";
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(screen(page)).toBeVisible();
  await expect(screen(page)).toContainText(/01 Oct 2026 through 14 Oct 2026 · SAST/);
  await expect(screen(page)).toContainText("7 registered entrants");
  await expect(own(page)).toContainText("#2");
  await expect(own(page)).toContainText("640");
  await expect(individualAward(page)).toContainText("Mila Ndlovu");
  await expect(individualAward(page)).toContainText("Nandi Jacobs");
  await expect(individualAward(page)).not.toContainText("Lebo Mokoena");
  await expect(individualAward(page)).toContainText(/R\s*45/);
  await expect(teamAward(page)).toContainText(/R\s*90/);
  await expect(teamAward(page)).toContainText("per winning team, not per member");
  await expect(teamAward(page)).toContainText("rounding remainder");
  await expect(screen(page)).toContainText("does not mean a payment has been made");
  await expect(screen(page)).not.toContainText(/LIVE|999,999|99,999|next month|paid out/);
  await expect(page.getByRole("button", { name: /Enter challenge|Withdraw entry|Update team|Reset/ })).toHaveCount(0);
  await page.getByRole("tab", { name: "Teams", exact: true }).click();
  const row = page.getByTestId(`challenge-team-${teamId}`);
  await expect(row).toContainText("4 registered entrants");
  await expect(row).toContainText("400");
  await expect(row).toContainText("1,600");
  await expect(row.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40");
  await expect(row).toContainText("Final result");
  await expect(row).not.toContainText(/Start logging|Keep logging/);
  expect(state.writes).toEqual([]);
});

test("no winners, genuine zero scores and empty standings do not invent a winner or payment", async ({ page }) => {
  const state = await install(page);
  const result = state.details[userA].challenge.results!;
  result.individualPrize.winnerIds = result.teamPrize.winnerIds = [];
  result.individuals = [{ userId: userA, name: "Mila Ndlovu", rank: 1, calories: 0 }];
  result.teams = [];
  state.details[userA].entry = { userId: userA, teamId: null };
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(own(page).getByText("0", { exact: true })).toBeVisible();
  await expect(screen(page).getByText("No eligible winner recorded. No prize was allocated.")).toHaveCount(2);
  await expect(screen(page).getByText("Prize winner", { exact: true })).toHaveCount(0);
  await expect(own(page)).not.toContainText("recorded individual prize winner");
  await page.getByRole("tab", { name: "Teams", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText("No team standings recorded");
  result.individuals = [];
  await invalidate(page, [`/api/global-challenges/${challengeId}`]);
  await page.getByRole("tab", { name: "Individuals", exact: true }).click();
  await expect(page.getByRole("tabpanel")).toContainText("No individual standings recorded");
  expect(state.writes).toEqual([]);
});

test("stored winners missing their name rows remain winners without exposing raw IDs or live fallbacks", async ({ page }) => {
  const state = await install(page);
  const result = state.details[userA].challenge.results!;
  result.individualPrize.winnerIds = ["private-missing-person-id"];
  result.teamPrize.winnerIds = ["private-missing-team-id"];
  result.individuals = result.individuals.filter(row => row.userId !== userA);
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(individualAward(page)).toContainText("Winning participant 1 (name unavailable)");
  await expect(teamAward(page)).toContainText("Winning team 1 (name unavailable)");
  await expect(own(page)).toContainText("Missing scores are not zero");
  await expect(own(page).getByText("Unavailable", { exact: true })).toHaveCount(2);
  await expect(screen(page)).not.toContainText(/private-missing|LIVE/);
  await page.getByRole("tab", { name: "Teams", exact: true }).click();
  await expect(page.getByTestId("contribution-pair")).toContainText("Your contribution unavailable");
  await expect(page.getByRole("progressbar")).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("missing snapshot explicitly unavailable, retry restores it without using live data", async ({ page }) => {
  const state = await install(page);
  const snapshot = state.details[userA].challenge.results;
  delete state.details[userA].challenge.results;
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(page.getByRole("alert")).toContainText("frozen result snapshot");
  await expect(page.getByRole("tab")).toHaveCount(0);
  await expect(screen(page)).not.toContainText(/LIVE|999|Prize allocation|Your final result/);
  state.details[userA].challenge.results = snapshot;
  await page.getByRole("button", { name: "Retry final results" }).click();
  await expect(page.getByRole("heading", { name: "Final standings" })).toBeVisible();
  expect(state.writes).toEqual([]);
});

test("solo, nonentrant and mismatched-account entries never invent a personal or team result", async ({ page }) => {
  const state = await install(page);
  state.details[userA].entry = { userId: userA, teamId: null };
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(own(page)).toContainText("You entered as an individual");
  await expect(own(page)).toContainText("640");
  await expect(own(page)).not.toContainText("Team rank");
  await page.getByRole("tab", { name: "Teams", exact: true }).click();
  await expect(page.getByTestId("contribution-pair")).toHaveCount(0);
  for (const entry of [null, { userId: userB, teamId }]) {
    state.details[userA].entry = entry;
    await invalidate(page, [`/api/global-challenges/${challengeId}`]);
    await expect(own(page)).toContainText("Cheering from the sidelines");
    await expect(own(page)).not.toContainText(/Your eligible calories|Individual rank|Your final result/);
    await expect(page.getByTestId("contribution-pair")).toHaveCount(0);
  }
  expect(state.writes).toEqual([]);
});

test("owner can switch to normal presentation and back without changing entries or final results", async ({ page }) => {
  const state = await install(page);
  state.owner = true;
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(page.getByText("Owner controls", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Normal view", exact: true }).click();
  await expect(page.getByText("Owner controls", { exact: true })).toHaveCount(0);
  await expect(own(page)).toContainText("640");
  await page.reload();
  await expect(page.getByRole("button", { name: "Normal view", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Owner view", exact: true }).click();
  await expect(page.getByText("Owner controls", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Finalize results|Approve after audit|Cancel challenge/ })).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("ended but unfinalized remains the existing provisional review screen and retains audit controls", async ({ page }) => {
  const state = await install(page);
  state.owner = true;
  state.details[userA].challenge.status = "published";
  state.details[userA].challenge.phase = "ended";
  state.details[userA].prizeEligibility = { requiredMembers: 0, qualifyingMembers: 3, eligible: true };
  state.details[userA].manualReviews = [{
    activityId: "activity-fixture", effectiveAt: "2026-10-14T12:00:00Z", userId: userA,
    userName: "Mila Ndlovu", date: "2026-10-14", calories: 640, source: "manual", attachmentUrl: null, approved: false,
  }];
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(screen(page)).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Standings", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finalize results", exact: true })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Approve after audit", exact: true })).toBeEnabled();
  await expect(own(page)).toContainText("while the owner reviews and finalizes results");
  expect(state.writes).toEqual([]);
});

test("refetch and failed authorization hide cached results; retry returns the verified snapshot", async ({ page }) => {
  const state = await install(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(own(page)).toContainText("640");
  state.hold = true;
  await invalidate(page, [`/api/global-challenges/${challengeId}`], false);
  await expect.poll(() => state.releases.length).toBe(1);
  await expect(screen(page)).toHaveCount(0);
  state.error = 403;
  state.hold = false;
  state.releases.splice(0).forEach(release => release());
  await expect(page.getByRole("alert")).toContainText("Could not load this challenge");
  await expect(screen(page)).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(/Mila Ndlovu|private detail error/);
  state.error = 0;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(own(page)).toContainText("640");
  state.authError = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect(screen(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toContainText("Could not load this challenge");
  state.authError = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await expect(own(page)).toContainText("640");
  expect(state.writes).toEqual([]);
});

test("account swaps, including return to a cached account, suppress prior private details while verifying", async ({ page }) => {
  const state = await install(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(own(page)).toContainText("640");
  state.account = userB;
  state.hold = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(screen(page)).toHaveCount(0);
  state.hold = false;
  state.releases.splice(0).forEach(release => release());
  await expect(own(page)).toContainText("280");
  await expect(screen(page)).not.toContainText("Mila Ndlovu");
  state.account = userA;
  state.hold = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(screen(page)).toHaveCount(0);
  state.hold = false;
  state.releases.splice(0).forEach(release => release());
  await expect(own(page)).toContainText("640");
  expect(state.writes).toEqual([]);
});

test("browse navigation goes to global challenges, never legacy archive or an automatic next challenge", async ({ page }) => {
  const state = await install(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await page.getByRole("link", { name: "Browse global challenges", exact: true }).click();
  await expect(page).toHaveURL(/\/global-challenges$/);
  expect(state.reads.some(path => path.includes("challenge-archive"))).toBe(false);
  expect(state.writes).toEqual([]);
});

test("light/dark 320/390 layouts, reduced motion and keyboard standings produce screenshot artifacts", async ({ page }) => {
  test.setTimeout(90_000);
  const state = await install(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`/global-challenges/${challengeId}`);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => localStorage.setItem("fayaflex_theme", theme), theme);
    await page.reload();
    await expect(screen(page)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect(screen(page).locator(".cr-trophy")).toHaveCSS("animation-name", "none");
    const individualTab = page.getByRole("tab", { name: "Individuals", exact: true });
    await individualTab.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("tab", { name: "Teams", exact: true })).toBeFocused();
    await expect(page.getByRole("tabpanel")).toContainText("Dawn Collective");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      for (const card of await screen(page).locator(".cr-card").all()) {
        expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      }
      await page.screenshot({ path: `/tmp/task28-results-${theme}-${width}.png`, fullPage: true });
    }
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: `/tmp/task28-results-${theme}-desktop.png`, fullPage: true });
  }
  expect(state.writes).toEqual([]);
});
