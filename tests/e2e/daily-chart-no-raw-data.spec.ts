import { expect, test } from "playwright/test";

for (const metric of ["calories", "steps"]) {
  test(`${metric} daily detail omits raw diagnostics and keeps the breakdown`, async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem("fayaflex_onboarding_seen_daily-test", "true");
      localStorage.setItem("fayaflex_profile_gate_complete_daily-test", "true");
    });
    await page.route("**/api/**", async route => {
      const url = new URL(route.request().url());
      let body: unknown = [];
      if (url.pathname === "/api/auth/user") body = { id: "daily-test", firstName: "Test", username: "daily-test" };
      if (url.pathname === "/api/stats/daily-breakdown") {
        expect(url.searchParams.get("metric")).toBe(metric);
        body = [{ date: "Oct 6", fullDate: "2026-10-06", value: 250 }];
      }
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.goto(`/daily-chart?metric=${metric}`);
    await expect(page.getByRole("heading", { name: metric === "calories" ? "Daily Calories" : "Daily Steps", exact: true })).toBeVisible();
    await expect(page.getByText("Daily Breakdown", { exact: true })).toBeVisible();
    await expect(page.getByText("Monthly Total", { exact: true })).toBeVisible();
    await expect(page.getByText("Today - Raw Data", { exact: true })).toHaveCount(0);
    await expect(page.locator('[data-testid^="text-diag-"]')).toHaveCount(0);
  });
}
