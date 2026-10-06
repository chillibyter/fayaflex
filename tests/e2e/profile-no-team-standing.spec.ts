import { expect, test } from "playwright/test";

test("profile keeps teams and individual ranking without team standings", async ({ page }) => {
  const teamRankRequests: string[] = [];
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_profile-test", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_profile-test", "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (/leaderboard\/team\/.+\/my-rank/.test(path)) teamRankRequests.push(path);
    let body: unknown = [];
    if (path === "/api/ai-coach/suggestions" || path === "/api/goals/suggested") body = null;
    if (path === "/api/auth/user") body = {
      id: "profile-test", username: "profile-test", firstName: "Test", lastName: "Member",
      createdAt: "2026-01-01T00:00:00Z",
    };
    if (path === "/api/teams") body = [{ id: "test-team", name: "Test Team", isMember: true, memberCount: 2 }];
    if (path === "/api/profile/stats") body = { totalWorkouts: 3, currentStreak: 2 };
    if (path === "/api/dashboard/stats") body = { calories: 300, steps: 1000, workouts: 3, rank: 2, totalActiveUsers: 10, percentile: 20 };
    if (path === "/api/leaderboard/user-rank") body = { rank: 2, total: 10 };
    if (path === "/api/app-notifications/unread-count") body = { count: 0 };
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
  await page.goto("/profile");
  await expect(page.getByTestId("text-user-name")).toHaveText("Test Member");
  await expect(page.getByText("My Teams", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Test Team", exact: false })).toHaveCount(1);
  await expect(page.getByTestId("widget-team-rank")).toHaveCount(0);
  await expect(page.getByText("Team Standing", { exact: true })).toHaveCount(0);
  await expect(page.locator('a[href="/leaderboard"]').first()).toBeVisible();
  expect(teamRankRequests).toEqual([]);
});
