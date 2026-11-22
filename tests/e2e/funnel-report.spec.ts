import { test, expect, type Page } from "playwright/test";
import { buildFunnelReport } from "../../server/funnelReport";
const makeReport = () => buildFunnelReport(new Date("2026-11-22T12:00:00Z"), [
  { period: "current", eligible: 10, activated: 4, active: 25, entrants: 3 },
  { period: "previous", eligible: 8, activated: 2, active: 20, entrants: 0 },
], [["current", 6, 2, 2], ["previous", 0, 0, 0]]);

async function setup(page: Page) {
  const state = { status: 200, body: makeReport() as unknown, hold: false, release: () => {} };
  await page.addInitScript(() => {
    for (const prefix of ["onboarding_seen", "profile_gate_complete", "activation_deferred"])
      localStorage.setItem(`fayaflex_${prefix}_funnel-fixture`, "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const send = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/admin/funnel") {
      if (state.hold) await new Promise<void>(resolve => { state.release = resolve; });
      return send(state.body, state.status);
    }
    if (path === "/api/auth/user") return send({ id: "funnel-fixture", username: "fixture", firstName: "Fixture", townId: "fixture-town" });
    if (path === "/api/activation/progress") return send({ hasMeaningfulActivity: true, healthConnected: true, teamJoined: true });
    if (path === "/api/app-notifications/unread-count") return send({ count: 0 });
    return send([]);
  });
  return state;
}

test("weekly funnel displays five honest metrics and fits both themes on mobile", async ({ page }) => {
  await setup(page);
  await page.goto("/admin/funnel");
  await expect(page.getByRole("article")).toHaveCount(5);
  await expect(page.getByRole("article", { name: "24-hour activation" })).toContainText("40%");
  await expect(page.getByRole("article", { name: "24-hour activation" })).toContainText("+15 percentage points");
  await expect(page.getByRole("article", { name: "Challenge entrants" })).toContainText("0 members");
  await expect(page.getByRole("article", { name: "Team participation" })).toContainText("Unavailable");
  await expect(page.getByRole("article", { name: "Sync acknowledgement rate" })).toContainText("80%");
  await expect(page.getByRole("article", { name: "Sync acknowledgement rate" })).toContainText("No denominator");
  for (const theme of ["light", "dark"]) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await expect(page.getByRole("heading", { name: "Weekly engagement funnel" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/funnel-${theme}.png`, fullPage: true });
  }
});

test("weekly funnel hides cached counts during refresh and revoked owner access", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/admin/funnel");
  await expect(page.getByRole("article")).toHaveCount(5);
  state.hold = true;
  await page.getByRole("button", { name: "Refresh report" }).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  state.status = 403; state.body = { message: "Private owner detail" }; state.release();
  await expect(page.getByRole("alert")).toContainText("Owner");
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("Private owner detail");
  state.hold = false; state.status = 200; state.body = makeReport();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article")).toHaveCount(5);
});

test("weekly funnel handles bad responses and source failure without fabricated zeros", async ({ page }) => {
  const state = await setup(page);
  state.body = { metrics: [] };
  await page.goto("/admin/funnel");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  state.status = 503;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article")).toHaveCount(0);
  state.status = 200;
  const report = makeReport();
  report.metrics[3] = { ...report.metrics[3], status: "unavailable", current: { value: null }, previous: { value: null } };
  state.body = report;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("article", { name: "Weekly active members" })).toContainText("25 members");
  await expect(page.getByRole("article", { name: "Sync acknowledgement rate" })).toContainText("Unavailable");
});
