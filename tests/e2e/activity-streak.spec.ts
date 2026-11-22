import { test, expect, type Page } from "playwright/test";

const viewer = "streak-viewer";
const otherViewer = "streak-other-viewer";
const target = "streak-teammate";
const otherTarget = "streak-other-teammate";
const teammateRoute = `/users/${target}/profile`;

async function mockStreaks(page: Page) {
  const state = {
    viewer,
    counts: { [viewer]: 8, [otherViewer]: 2, [target]: 13, [otherTarget]: 0 } as Record<string, unknown>,
    forbidden: false,
    fail: false,
    hold: false,
    releases: [] as Array<() => void>,
    reads: [] as string[],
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
    const path = new URL(request.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    const user = (id: string) => ({
      id, username: id, firstName: id === target ? "Thandi" : "Alex", lastName: "Vale",
      createdAt: "2026-01-12T10:00:00Z",
    });
    if (request.method() !== "GET") state.writes.push(`${request.method()} ${path}`);
    if (path === "/api/auth/user") return reply(user(state.viewer));
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2,
    });
    if (path === "/api/profile/stats" || /^\/api\/users\/[^/]+\/stats$/.test(path)) {
      const account = state.viewer;
      const id = path === "/api/profile/stats" ? account : path.split("/")[3];
      const count = state.counts[id];
      state.reads.push(`${account}:${id}`);
      if (state.hold) await new Promise<void>(resolve => state.releases.push(resolve));
      if (state.forbidden) return reply({ message: "Private streak denied" }, 403);
      if (state.fail) return reply({ message: "Internal streak failure" }, 503);
      return reply({ currentStreak: count, totalWorkouts: 17, totalCalories: 1340, totalSteps: 6820 });
    }
    if (/^\/api\/users\/[^/]+\/profile$/.test(path)) return reply(user(path.split("/")[3]));
    if (path.endsWith("/comparison-stats")) return reply(null);
    if (path === "/api/dashboard/stats") return reply({ calories: 1340, steps: 6820, workouts: 17, rank: 3 });
    if (path === "/api/leaderboard/user-rank") return reply({ rank: 3, total: 18 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    if (path === "/api/ai-coach/suggestions" || path === "/api/goals/suggested") return reply(null);
    if (path === "/api/workout-share-candidates") return reply({ candidate: null });
    if (path === "/api/team-feed") return reply({ items: [], nextCursor: null });
    if (path === "/api/stakes/active") return reply(null);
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

async function navigate(page: Page, path: string) {
  await page.evaluate(path => {
    window.history.pushState({}, "", path);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

function release(state: Awaited<ReturnType<typeof mockStreaks>>) {
  state.hold = false;
  for (const resolve of state.releases.splice(0)) resolve();
}

for (const path of ["/profile", teammateRoute]) {
  test(`${path}: actual API count, zero, keyboard explanation and focus return`, async ({ page }) => {
    const state = await mockStreaks(page);
    await page.goto(path);
    const pill = page.getByTestId("activity-streak");
    await expect(pill).toHaveText(path === "/profile" ? "8 day streak" : "13 day streak");
    await pill.focus();
    await page.keyboard.press("Enter");
    const explanation = page.getByRole("dialog", { name: "How activity streaks work" });
    await expect(explanation).toBeVisible();
    await expect(explanation).toContainText("SAST, UTC+2");
    await expect(explanation).toContainText("at least one recorded workout or positive calories, steps, duration or distance");
    await expect(explanation).toContainText("duplicate records");
    await expect(explanation).toContainText("until today ends");
    await expect(explanation).toContainText("missing a day resets");
    await expect(explanation).toContainText("opening the app don’t count");
    await expect(explanation).toContainText("future dates are ignored");
    await expect(explanation).toContainText("backfilled syncs recalculate the full history");
    await expect(explanation).toContainText("Earned badges stay yours");
    await page.keyboard.press("Escape");
    await expect(explanation).not.toBeVisible();
    await expect(pill).toBeFocused();
    await page.keyboard.press("Space");
    await expect(explanation).toBeVisible();
    await explanation.getByRole("button", { name: "Close streak explanation" }).click();
    await expect(pill).toBeFocused();
    state.counts[path === "/profile" ? viewer : target] = 0;
    await invalidate(page, [path === "/profile" ? "/api/profile/stats" : `/api/users/${target}/stats`]);
    await expect(pill).toHaveText("0 day streak");
    const bounds = await pill.boundingBox();
    expect(bounds!.height).toBeGreaterThanOrEqual(44);
    expect(bounds!.width).toBeGreaterThanOrEqual(44);
    expect(state.writes).toEqual([]);
  });
}

test("loading, invalid and unavailable counts never become zero", async ({ page }) => {
  const state = await mockStreaks(page);
  state.hold = true;
  await page.goto("/profile");
  const pill = page.getByTestId("activity-streak");
  await expect(pill).toHaveAccessibleName(/Loading streak/);
  await expect(pill).not.toContainText("0 day streak");
  release(state);
  await expect(pill).toHaveText("8 day streak");
  for (const invalid of [null, -1, 1.5, "7", "NaN", 1e100, undefined]) {
    state.counts[viewer] = invalid;
    await invalidate(page, ["/api/profile/stats"]);
    await expect(pill).toHaveText("Streak unavailable");
    await expect(pill).not.toContainText("0 day streak");
  }
  state.fail = true;
  await invalidate(page, ["/api/profile/stats"]);
  await expect(pill).toHaveText("Streak unavailable");
  state.fail = false;
  state.counts[viewer] = 4;
  await invalidate(page, ["/api/profile/stats"]);
  await expect(pill).toHaveText("4 day streak");
});

test("own stats are account-keyed and preserve prefix invalidation", async ({ page }) => {
  const state = await mockStreaks(page);
  await page.goto("/profile");
  const pill = page.getByTestId("activity-streak");
  await expect(pill).toHaveText("8 day streak");
  state.viewer = otherViewer;
  state.hold = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(pill).toHaveAccessibleName(/Loading streak/);
  await expect(pill).not.toContainText("8 day streak");
  release(state);
  await expect(pill).toHaveText("2 day streak");
  expect(state.reads).toContain(`${otherViewer}:${otherViewer}`);
  state.counts[otherViewer] = 3;
  await invalidate(page, ["/api/profile/stats"]);
  await expect(pill).toHaveText("3 day streak");
});

test("teammate target and viewer swaps never flash cached private streaks through a 403", async ({ page }) => {
  const state = await mockStreaks(page);
  await page.goto(teammateRoute);
  const pill = page.getByTestId("activity-streak");
  await expect(pill).toHaveText("13 day streak");
  state.hold = true;
  await navigate(page, `/users/${otherTarget}/profile`);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(pill).toHaveAccessibleName(/Loading streak/);
  await expect(pill).not.toContainText("13 day streak");
  release(state);
  await expect(pill).toHaveText("0 day streak");
  await navigate(page, teammateRoute);
  await expect(pill).toHaveText("13 day streak");
  state.viewer = otherViewer;
  state.forbidden = true;
  state.hold = true;
  await invalidate(page, ["/api/auth/user"]);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(pill).not.toContainText("13 day streak");
  release(state);
  await expect(page.getByText("Unable to view this profile.", { exact: false })).toBeVisible();
  await expect(pill).toHaveCount(0);
  expect(state.reads).toContain(`${otherViewer}:${target}`);
  // Returning to an account with a previously cached success still requires verification.
  state.viewer = viewer;
  await invalidate(page, ["/api/auth/user"]);
  await expect(pill).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Private streak denied");
  expect(state.writes).toEqual([]);
});

test("a same-viewer refetch hides cached success while authorization is pending and after 403", async ({ page }) => {
  const state = await mockStreaks(page);
  await page.goto(teammateRoute);
  const pill = page.getByTestId("activity-streak");
  await expect(pill).toHaveText("13 day streak");
  state.forbidden = true;
  state.hold = true;
  const refresh = invalidate(page, [`/api/users/${target}/stats`]);
  await expect.poll(() => state.releases.length).toBeGreaterThan(0);
  await expect(pill).toHaveAccessibleName(/Loading streak/);
  await expect(pill).not.toContainText("13 day streak");
  release(state);
  await refresh;
  await expect(pill).toHaveCount(0);
  await expect(page.getByText("Unable to view this profile.", { exact: false })).toBeVisible();
});

test("Pulse pill and explanation fit 390px and 320px in both themes", async ({ page }) => {
  await mockStreaks(page);
  await page.goto("/profile");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => localStorage.setItem("fayaflex_theme", theme), theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      const pill = page.getByTestId("activity-streak");
      await expect(pill).toHaveText("8 day streak");
      const box = await pill.boundingBox();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
      await page.screenshot({ path: `/tmp/activity-streak-${theme}${width === 320 ? "-320" : ""}.png` });
      await pill.click();
      const explanation = page.getByTestId("activity-streak-explanation");
      await expect(explanation).toBeVisible();
      const bounds = await explanation.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      expect(await explanation.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await page.screenshot({ path: `/tmp/activity-streak-popover-${theme}${width === 320 ? "-320" : ""}.png` });
      await page.keyboard.press("Escape");
    }
  }
});
