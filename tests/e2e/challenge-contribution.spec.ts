import { test, expect, type Page } from "playwright/test";
import type { GlobalChallengeDetails } from "../../shared/globalChallenge";

const userA = "challenge-share-viewer";
const userB = "challenge-share-other";
const challengeId = "contribution-challenge";
const teamId = "registered-team";
const stakeId = "contribution-stake";
function details(userId: string, calories = 500): GlobalChallengeDetails {
  return {
    challenge: {
      id: challengeId, title: "Community effort", description: "A recorded challenge fixture.",
      startDate: "2026-10-01", endDate: "2026-10-31", registrationCutoffDate: null,
      timezone: "Africa/Johannesburg", teamPrizeCents: 18000, individualPrizeCents: 9000,
      status: "published", phase: "active", createdBy: "fixture-owner",
      createdAt: "2026-09-01T12:00:00Z", finalizedAt: null,
    },
    entry: { userId, teamId },
    individuals: [{ userId, name: "Alex Vale", calories, rank: 1 }],
    teams: [
      { teamId, name: "Morning Crew", calories: 1000, averageCalories: 100, memberCount: 10, rank: 1 },
      { teamId: "other-team", name: "Evening Crew", calories: 800, averageCalories: 80, memberCount: 10, rank: 2 },
    ],
    entriesCount: 20, rules: ["Only eligible activity within the challenge dates counts."],
  };
}
function stakeDetails(userId: string, score = 500) {
  return {
    stake: {
      id: stakeId, teamId, opponentTeamId: "other-team" as string | null, creatorId: "fixture-owner",
      title: "Team effort stake", description: "A bounded scoring fixture.", stakeAmount: "Post-workout smoothies",
      metric: "calories", startDate: "2026-10-01", endDate: "2026-10-31",
      status: "active", createdAt: "2026-09-28T12:00:00Z", completedAt: null,
      winnerTeamId: null, winnerUserId: null,
    },
    hostTeam: { id: teamId, name: "Morning Crew" },
    opponentTeam: { id: "other-team", name: "Evening Crew" },
    participants: [{
      userId, teamId, joinedAt: "2026-10-13T18:00:00Z",
      firstName: "Alex", lastName: "Vale", username: "fixture-member",
      avatarId: null, profileImageUrl: null,
    }],
    individualScores: [{ userId, teamId, score }],
    teamTotals: { [teamId]: 1000, "other-team": 800 } as Record<string, number>,
  };
}

async function mockJourney(page: Page) {
  await page.clock.install({ time: new Date("2026-10-14T12:00:00Z") });
  const state = {
    userId: userA,
    challenges: { [userA]: details(userA), [userB]: details(userB, 250) } as Record<string, GlobalChallengeDetails>,
    stakes: { [userA]: stakeDetails(userA), [userB]: stakeDetails(userB, 125) } as Record<string, ReturnType<typeof stakeDetails>>,
    challengeFailure: false,
    stakeForbidden: false,
    holdDetail: false,
    releaseDetails: [] as Array<() => void>,
    reads: [] as string[],
    writes: [] as Array<{ path: string; body: unknown }>,
  };
  await page.addInitScript(ids => {
    for (const id of ids) {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    }
    Object.defineProperty(window, "umami", { configurable: false, value: { track() {} } });
  }, [userA, userB]);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    const account = state.userId;
    state.reads.push(`${request.method()} ${path}`);
    if (path === "/api/auth/user") return reply({
      id: account, username: account, firstName: "Alex", lastName: "Vale", townId: "fixture-town",
    });
    if (path === "/api/global-challenges") return reply({
      challenges: [state.challenges[account].challenge], currentUserId: account, canManage: false,
    });
    if (path === `/api/global-challenges/${challengeId}/enter`) {
      const body = request.method() === "DELETE" ? null : request.postDataJSON();
      state.writes.push({ path, body });
      state.challenges[account].entry = body === null ? null : { userId: account, teamId: body.teamId };
      return reply(state.challenges[account]);
    }
    if (path === `/api/global-challenges/${challengeId}`) {
      if (state.holdDetail) await new Promise<void>(resolve => state.releaseDetails.push(resolve));
      return state.challengeFailure ? reply({ message: "private challenge error" }, 503) : reply(state.challenges[account]);
    }
    if (path === `/api/stakes/${stakeId}/join`) {
      state.writes.push({ path, body: request.postDataJSON() });
      state.stakes[account].participants = stakeDetails(account).participants;
      return reply({ joined: true });
    }
    if (path === `/api/stakes/${stakeId}/accept`) {
      const body = request.postDataJSON();
      state.writes.push({ path, body });
      state.stakes[account].stake.status = body.accept ? "active" : "declined";
      return reply({ accepted: body.accept });
    }
    if (path === `/api/stakes/${stakeId}`) {
      return state.stakeForbidden ? reply({ message: "private stake error" }, 403) : reply(state.stakes[account]);
    }
    if (path === "/api/teams") return reply([{ id: "current-membership-team", name: "Current team" }]);
    if (path === "/api/activation/progress") return reply({
      healthConnected: true, teamJoined: true, hasMeaningfulActivity: true, activeTeammates: 2,
    });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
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
const teamRow = (page: Page) => page.getByTestId(`challenge-team-${teamId}`);
async function openTeams(page: Page) {
  await page.getByRole("tab", { name: "Teams", exact: true }).click();
  await expect(teamRow(page)).toBeVisible();
}

test("challenge share uses registered team total 1000, not average 100 or present-day membership", async ({ page }) => {
  const state = await mockJourney(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await openTeams(page);
  const row = teamRow(page);
  await expect(row.locator(".fi-score")).toContainText("100");
  await expect(row.locator(".fi-row")).toContainText("10 registered entrants");
  const pair = row.getByTestId("contribution-pair");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /500 of 1,000.*challenge total: 50%/);
  await expect(pair).toContainText("Share of challenge total");
  await expect(pair).toContainText(/0?1 Oct 2026 through 31 Oct 2026 · SAST/);
  await expect(pair).not.toContainText("monthly");
  await expect(page.getByTestId("challenge-team-other-team").getByTestId("contribution-pair")).toHaveCount(0);
  expect(state.writes).toEqual([]);
  expect(state.reads).toContain(`GET /api/global-challenges/${challengeId}`);
  expect(state.reads.some(path => path.includes(`${challengeId}/${userA}`))).toBe(false);
});

test("final contribution and individual standings use the same frozen snapshot despite contradictory live values", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.challenges[userA];
  detail.challenge.phase = "finalized";
  detail.challenge.status = "finalized";
  detail.individuals[0].calories = 999;
  const prize = { winnerIds: [], prizeCents: 0, shareCents: 0, remainderCents: 0 };
  detail.challenge.results = {
    teams: [{ ...detail.teams[0], calories: 2000, averageCalories: 200 }],
    individuals: [{ userId: userA, name: "Final Alex", calories: 500, rank: 1 }],
    entriesCount: 10, finalizedAt: "2026-11-01T12:00:00Z", teamPrize: prize, individualPrize: prize,
  };
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(page.getByRole("tabpanel")).toContainText("Final Alex");
  await expect(page.getByRole("tabpanel")).not.toContainText("999");
  await openTeams(page);
  const pair = teamRow(page).getByTestId("contribution-pair");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
  await expect(pair).toContainText("500 of 2,000");
  await expect(pair).toContainText("Final result");
  await expect(pair).not.toContainText(/Start logging|Keep logging/);
  // A missing final individual must not fall back to the live 999.
  detail.challenge.results.individuals = [];
  await invalidate(page, [`/api/global-challenges/${challengeId}`]);
  await expect(pair).toContainText("Your contribution unavailable");
  await expect(pair.getByRole("progressbar")).toHaveCount(0);
});

test("zero, inconsistent and missing eligible scores remain distinct; solo/nonentrant/wrong-account entries have no pair", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.challenges[userA];
  detail.teams[0].calories = detail.individuals[0].calories = 0;
  await page.goto(`/global-challenges/${challengeId}`);
  await openTeams(page);
  const pair = teamRow(page).getByTestId("contribution-pair");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  await expect(pair).toContainText("0%");
  detail.teams[0].calories = 1000;
  detail.individuals[0].calories = 1200;
  await invalidate(page, [`/api/global-challenges/${challengeId}`]);
  await expect(pair).toContainText("Your contribution unavailable");
  await expect(pair.getByRole("progressbar")).toHaveCount(0);
  detail.individuals = [];
  await invalidate(page, [`/api/global-challenges/${challengeId}`]);
  await expect(pair).toContainText("Your contribution unavailable");
  for (const entry of [null, { userId: userA, teamId: null }, { userId: userB, teamId }]) {
    detail.entry = entry;
    await invalidate(page, [`/api/global-challenges/${challengeId}`]);
    await expect(page.getByTestId("contribution-pair")).toHaveCount(0);
  }
});

test("ended, upcoming and cancelled challenges never prompt logging through their contribution pair", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.challenges[userA];
  detail.individuals[0].calories = detail.teams[0].calories = 0;
  await page.goto(`/global-challenges/${challengeId}`);
  await openTeams(page);
  for (const phase of ["ended", "upcoming", "cancelled"] as const) {
    detail.challenge.phase = phase;
    detail.challenge.status = phase === "cancelled" ? "cancelled" : "published";
    await invalidate(page, [`/api/global-challenges/${challengeId}`]);
    const pair = teamRow(page).getByTestId("contribution-pair");
    await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    await expect(pair).not.toContainText(/Start logging|Keep logging/);
  }
});

test("entry actions still update the actual account-keyed challenge cache", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.challenges[userA];
  detail.entry = null;
  detail.challenge.startDate = "2099-10-01";
  detail.challenge.endDate = "2099-10-14";
  detail.challenge.phase = "upcoming";
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await journey.getByRole("button", { name: "Enter challenge", exact: true }).click();
  await expect(journey).toContainText("You're entered as an individual.");
  expect(state.writes[0]).toEqual({ path: `/api/global-challenges/${challengeId}/enter`, body: { teamId: null } });
  await journey.getByRole("button", { name: "With my team" }).click();
  await journey.getByRole("button", { name: "Update team", exact: true }).click();
  await expect(journey).toContainText("Current team");
  expect(state.writes[1]).toEqual({
    path: `/api/global-challenges/${challengeId}/enter`, body: { teamId: "current-membership-team" },
  });
});

test("stake shares use server window scores and participant team even for late joiners; units match each metric", async ({ page }) => {
  const state = await mockJourney(page);
  await page.goto(`/stakes/${stakeId}`);
  const pair = page.getByTestId("stake-contribution");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  await expect(pair).toContainText("Your calories: 500");
  await expect(pair).toContainText(/0?1 Oct 2026 through 31 Oct 2026/);
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuetext", /stake total: 50%/);
  expect(state.stakes[userA].participants[0].joinedAt).toBe("2026-10-13T18:00:00Z");
  const detail = state.stakes[userA];
  for (const [metric, label, score, total] of [
    ["steps", "steps", 12000, 24000],
    ["workouts", "workout days", 3, 6],
  ] as const) {
    detail.stake.metric = metric;
    detail.individualScores[0].score = score;
    detail.teamTotals[teamId] = total;
    await invalidate(page, ["/api/stakes", stakeId]);
    await expect(pair.getByRole("group")).toHaveAccessibleName(`Team ${label}`);
    await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    await expect(page.getByTestId(`row-leaderboard-${userA}`)).toContainText(label);
    await expect(page.getByTestId("text-host-total").locator("..")).toContainText(label);
    await expect(page.getByTestId("text-opp-total").locator("..")).toContainText(label);
    await expect(page.getByTestId(`row-leaderboard-${userA}`)).not.toContainText(" cal");
  }
  expect(state.writes).toEqual([]);
  expect(state.reads).toContain(`GET /api/stakes/${stakeId}`);
  expect(state.reads.some(path => path.includes(`${stakeId}/${userA}`))).toBe(false);
});

test("missing stake scores/totals are unavailable, zero is genuine, and no closed window asks for more activity", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.stakes[userA];
  detail.individualScores[0].score = 0;
  detail.teamTotals[teamId] = 0;
  await page.goto(`/stakes/${stakeId}`);
  const pair = page.getByTestId("stake-contribution");
  await expect(pair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  for (const status of ["completed", "cancelled", "pending", "declined"]) {
    detail.stake.status = status;
    await invalidate(page, ["/api/stakes", stakeId]);
    await expect(pair).toBeVisible();
    await expect(pair).not.toContainText(/Start logging|Keep logging/);
  }
  detail.stake.status = "active";
  detail.stake.endDate = "2026-10-13";
  await invalidate(page, ["/api/stakes", stakeId]);
  await expect(pair).not.toContainText(/Start logging|Keep logging/);
  delete detail.teamTotals[teamId];
  await invalidate(page, ["/api/stakes", stakeId]);
  await expect(pair).toContainText("Your contribution unavailable");
  await expect(page.getByTestId("text-host-total")).toHaveText("Unavailable");
  await expect(pair.getByRole("progressbar")).toHaveCount(0);
  detail.teamTotals[teamId] = 1000;
  detail.individualScores = [];
  await invalidate(page, ["/api/stakes", stakeId]);
  await expect(pair).toContainText("Your contribution unavailable");
  await expect(pair.getByRole("progressbar")).toHaveCount(0);
  await expect(page.getByText("Participant scores are not available yet.")).toBeVisible();
  detail.individualScores = [{ userId: userA, teamId, score: 1500 }];
  await invalidate(page, ["/api/stakes", stakeId]);
  await expect(pair).toContainText("Your contribution unavailable");
  await expect(pair.getByRole("progressbar")).toHaveCount(0);
});

test("stake join, accept and decline actions remain wired; nonparticipants get no invented share", async ({ page }) => {
  const state = await mockJourney(page);
  const detail = state.stakes[userA];
  detail.participants = [];
  await page.goto(`/stakes/${stakeId}`);
  await expect(page.getByTestId("stake-contribution")).toHaveCount(0);
  await page.getByTestId("button-join-stake").click();
  await expect(page.getByTestId("stake-contribution").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  expect(state.writes[0]).toEqual({ path: `/api/stakes/${stakeId}/join`, body: {} });
  for (const accept of [true, false]) {
    detail.stake.status = "pending";
    detail.participants[0].teamId = "other-team";
    await invalidate(page, ["/api/stakes", stakeId]);
    await page.getByTestId(accept ? "button-accept-stake" : "button-decline-stake").click();
    await expect(page.getByTestId("button-accept-stake")).toHaveCount(0);
    expect(state.writes.at(-1)).toEqual({ path: `/api/stakes/${stakeId}/accept`, body: { accept } });
  }
});

test("account changes and authorization failures never expose another viewer's challenge/stake share", async ({ page }) => {
  const state = await mockJourney(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await openTeams(page);
  await expect(teamRow(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  state.userId = userB;
  state.holdDetail = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releaseDetails.length).toBeGreaterThan(0);
  await expect(page.getByTestId("contribution-pair")).toHaveCount(0);
  state.holdDetail = false;
  for (const release of state.releaseDetails.splice(0)) release();
  await openTeams(page);
  await expect(teamRow(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
  await page.goto(`/stakes/${stakeId}`);
  await expect(page.getByTestId("stake-contribution").getByRole("progressbar")).toHaveAttribute("aria-valuenow", "12.5");
  state.userId = userA;
  state.stakeForbidden = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect(page.getByRole("alert")).toContainText("authorized team members");
  await expect(page.getByTestId("stake-contribution")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("private stake error");
});

test("challenge errors hide cached personal data and expose a working retry", async ({ page }) => {
  const state = await mockJourney(page);
  await page.goto(`/global-challenges/${challengeId}`);
  await openTeams(page);
  await expect(teamRow(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  state.challengeFailure = true;
  await invalidate(page, [`/api/global-challenges/${challengeId}`]);
  await expect(page.getByRole("alert")).toContainText("Could not load this challenge");
  await expect(page.getByTestId("contribution-pair")).toHaveCount(0);
  state.challengeFailure = false;
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  await openTeams(page);
  await expect(teamRow(page).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
});

test("both themed routes keep pairs inside 320/390px bounds with screenshot artifacts", async ({ page }) => {
  test.setTimeout(90_000); // Two routes, two themes and four viewport captures.
  await mockJourney(page);
  await page.goto(`/global-challenges/${challengeId}`);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => localStorage.setItem("fayaflex_theme", theme), theme);
    await page.reload();
    await openTeams(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const pair = teamRow(page).getByTestId("contribution-pair");
      await expect(pair.locator(".ff-contribution__fill")).toHaveCSS("background-color", "rgb(25, 122, 72)");
      await pair.scrollIntoViewIfNeeded();
      const bounds = await pair.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      expect(await pair.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: width === 390
        ? `/tmp/challenge-contribution-${theme}.png` : `/tmp/challenge-contribution-${theme}-320.png` });
    }
    await page.goto(`/stakes/${stakeId}`);
    const stakePair = page.getByTestId("stake-contribution");
    await expect(stakePair.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await stakePair.scrollIntoViewIfNeeded();
      const bounds = await stakePair.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: width === 390
        ? `/tmp/stake-contribution-${theme}.png` : `/tmp/stake-contribution-${theme}-320.png` });
    }
    await page.goto(`/global-challenges/${challengeId}`);
  }
});
