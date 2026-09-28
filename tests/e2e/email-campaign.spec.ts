import { expect, test, type Page } from "playwright/test";

async function setup(page: Page, options: { owner?: boolean; live?: boolean; error?: boolean } = {}) {
  let cancelled = false;
  let pushCancelled = false;
  let statusRequests = 0;
  let pushStatusRequests = 0;
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_campaign-test", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_campaign-test", "true");
    localStorage.setItem("fayaflex_activation_deferred_campaign-test", "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    let status = 200;
    if (path === "/api/auth/user") {
      body = { id: "campaign-test", username: "CampaignTester", firstName: "Test", townId: "test-town" };
    } else if (path === "/api/global-challenges") {
      body = { challenges: [], canManage: options.owner !== false, currentUserId: "campaign-test" };
    } else if (path === "/api/email-campaigns/october-announcement/cancel") {
      expect(route.request().method()).toBe("POST");
      cancelled = true;
      body = { status: "cancelled" };
    } else if (path === "/api/email-campaigns/october-announcement") {
      statusRequests++;
      status = options.error ? 503 : 200;
      body = options.error ? { message: "Campaign status unavailable" } : {
        id: "october-2026-announcement",
        subject: "Team up or go solo — join the FayaFlex October Challenge",
        scheduledAt: "2026-09-29T08:00:00.000Z",
        expiresAt: "2026-09-29T21:59:59.000Z",
        status: cancelled ? "cancelled" : options.live ? "scheduled" : "awaiting_publish",
        enabled: Boolean(options.live),
        environment: options.live ? "production" : "development",
        counts: { pending: 57, sending: 0, sent: 0, failed: 0, uncertain: 0, suppressed: 0 },
        lastError: null,
      };
    } else if (path === "/api/push-campaigns/october-announcement/cancel") {
      expect(route.request().method()).toBe("POST");
      pushCancelled = true;
      body = { status: "cancelled" };
    } else if (path === "/api/push-campaigns/october-announcement") {
      pushStatusRequests++;
      body = {
        id: "october-2026-native-announcement",
        title: "Join the October challenge",
        scheduledAt: "2026-09-29T08:00:00.000Z",
        expiresAt: "2026-09-29T21:59:59.000Z",
        status: pushCancelled ? "cancelled" : options.live ? "scheduled" : "awaiting_publish",
        enabled: Boolean(options.live),
        environment: options.live ? "production" : "development",
        counts: { pending: 3, sending: 0, attempting: 0, sent: 0, uncertain: 0, suppressed: 0 },
        lastError: null,
      };
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return { wasCancelled: () => cancelled, statusRequests: () => statusRequests,
    pushWasCancelled: () => pushCancelled, pushStatusRequests: () => pushStatusRequests };
}

test("owner preview clearly says schedule is not live and uses SAST", async ({ page }) => {
  await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/global-challenges");
  await expect(page.getByText("Awaiting publish — this campaign is not live and will not send.")).toBeVisible();
  await expect(page.getByText(/Scheduled:.*29 Sept? 2026.*10:00.*SAST/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel campaign", exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("production owner can confirm cancellation and sees persisted status", async ({ page }) => {
  const state = await setup(page, { live: true });
  await page.goto("/global-challenges");
  await page.getByRole("button", { name: "Cancel campaign", exact: true }).click();
  expect(state.wasCancelled()).toBe(false);
  await page.getByRole("button", { name: "Confirm cancellation", exact: true }).click();
  await expect(page.getByText("cancelled", { exact: true })).toBeVisible();
  expect(state.wasCancelled()).toBe(true);
  await expect(page.getByRole("button", { name: "Cancel campaign", exact: true })).toBeDisabled();
  await expect(page.getByText("Accepted by mail server 0")).toBeVisible();
});

test("ordinary members do not see or query campaign management", async ({ page }) => {
  const state = await setup(page, { owner: false });
  await page.goto("/global-challenges");
  await expect(page.getByText("No global challenges yet")).toBeVisible();
  await expect(page.getByText("October announcement campaign")).toHaveCount(0);
  expect(state.statusRequests()).toBe(0);
  expect(state.pushStatusRequests()).toBe(0);
});

test("native push owner card shows web-only exclusion and is inert outside production", async ({ page }) => {
  await setup(page);
  await page.goto("/global-challenges");
  await expect(page.getByText("October native push & inbox announcement")).toBeVisible();
  await expect(page.getByText(/Web-only members are excluded/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel push campaign" })).toBeDisabled();
});

test("production owner explicitly confirms native push cancellation", async ({ page }) => {
  const state = await setup(page, { live: true });
  await page.goto("/global-challenges");
  await page.getByRole("button", { name: "Cancel push campaign" }).click();
  expect(state.pushWasCancelled()).toBe(false);
  await page.getByRole("button", { name: "Confirm cancellation" }).click();
  expect(state.pushWasCancelled()).toBe(true);
  await expect(page.getByRole("button", { name: "Cancel push campaign" })).toBeDisabled();
  expect(state.wasCancelled()).toBe(false);
});

test("campaign status errors are explicit", async ({ page }) => {
  await setup(page, { error: true });
  await page.goto("/global-challenges");
  await expect(page.getByText("October campaign status could not be loaded.")).toBeVisible({ timeout: 15000 });
});