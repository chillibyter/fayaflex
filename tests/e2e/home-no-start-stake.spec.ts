import { expect, test } from "playwright/test";

for (const hasStake of [false, true]) {
  test(`home hides start stake with active stake=${hasStake}`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("fayaflex_onboarding_seen_home-test", "true");
      localStorage.setItem("fayaflex_profile_gate_complete_home-test", "true");
      localStorage.setItem("fayaflex_activation_deferred_home-test", "true");
    });
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = [];
      if (path === "/api/auth/user") body = { id: "home-test", username: "home-test", firstName: "Test", townId: "town" };
      if (path === "/api/feed/top-burner-today") body = { userId: null, calories: 0 };
      if (path === "/api/stakes/active") body = hasStake
        ? { stake: { id: "existing", title: "Existing stake", endDate: "2026-10-20" }, individualScores: [], teamTotals: {} }
        : null;
      await route.fulfill({ json: body });
    });
    await page.goto("/");
    await expect(page.getByTestId("input-compose")).toBeVisible();
    await expect(page.getByTestId("card-pulse-no-stake")).toHaveCount(0);
    await expect(page.getByText("Start a stake", { exact: true })).toHaveCount(0);
    await expect(page.getByTestId("card-pulse-team-rank")).toBeVisible();
    await expect(page.getByTestId("ring-pulse-calories")).toBeVisible();
    await expect(page.getByTestId("card-pulse-active-stake")).toHaveCount(hasStake ? 1 : 0);
    if (hasStake) await expect(page.getByRole("link", { name: /Existing stake/ })).toHaveAttribute("href", "/stakes/existing");
  });
}
