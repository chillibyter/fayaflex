import { expect, test, type Page } from "playwright/test";

async function setup(page: Page, options: {
  owner?: boolean; live?: boolean; error?: boolean; recovery?: "blocked" | "error" | "ambiguous";
  category?: string;
} = {}) {
  let cancelled = false;
  let pushCancelled = false;
  let statusRequests = 0;
  let pushStatusRequests = 0;
  let recoveryRequests = 0;
  let recovered = false;
  await page.clock.setFixedTime(new Date("2026-09-29T10:00:00.000Z"));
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
    } else if (path === "/api/email-campaigns/october-announcement/recover-retry-batch") {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({
        confirmation: "I AUTHORIZE THE BLOCKED OCTOBER RETRY RECOVERY",
      });
      recoveryRequests++;
      if (options.recovery === "error") {
        status = 409;
        body = { message: "Retry batch recovery was rejected" };
      } else if (options.recovery === "blocked" && !recovered) {
        recovered = true;
        body = { queued: 2, status: "queued" };
      } else {
        status = 409;
        body = { message: "No eligible retries remain" };
      }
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
        retryCounts: {
          pending: recovered ? 2 : 0, sending: 0, sent: 0, uncertain: 0, suppressed: 0,
          failed: options.recovery && !recovered ? 1 : 0,
          blocked: options.recovery && !recovered ? 2 : 0,
        },
        latestRetry: options.recovery ? {
          status: recovered ? "pending" : "blocked",
          errorCode: recovered ? null : "SMTP_REJECTED",
          errorCategory: options.category ?? "sending_blocked",
          smtpResponseCode: recovered ? null : 550,
          finishedAt: recovered ? null : "2026-09-29T09:30:00.000Z",
        } : null,
        latestDeliveryError: options.category ? { category: options.category, finishedAt: "2026-09-29T09:00:00.000Z" } : null,
        recovery: {
          eligibleCount: options.recovery && !recovered ? 2 : 0,
          historyCount: recovered ? 3 : 0,
          inFlight: recovered,
          ambiguous: options.recovery === "ambiguous",
        },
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
    recoveryRequests: () => recoveryRequests, wasRecovered: () => recovered,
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

test("owner explicitly confirms blocked retry recovery; a subsequent duplicate is disabled", async ({ page }) => {
  const state = await setup(page, { live: true, recovery: "blocked" });
  await page.goto("/global-challenges");
  await expect(page.getByText("Retry recovery: 2 eligible; 0 prior outcomes preserved in recovery history.")).toBeVisible();
  await expect(page.getByText("Latest retry issue: Sending blocked.")).toBeVisible();
  await expect(page.getByText(/Check outgoing-mail restrictions in Zoho/)).toBeVisible();
  const recover = page.getByRole("button", { name: "Recover blocked retry batch (2)" });
  await expect(recover).toBeEnabled();
  await page.screenshot({ path: "/tmp/email-recovery-owner.png", fullPage: true });
  await recover.click();
  await expect(page.getByRole("heading", { name: "Restart blocked October email retries?" })).toBeVisible();
  await expect(page.getByText(/never-attempted blocked rows and definitive 5xx message rejections only/)).toBeVisible();
  expect(state.recoveryRequests()).toBe(0);
  await page.getByRole("button", { name: "Keep stopped" }).click();
  expect(state.recoveryRequests()).toBe(0);
  await recover.click();
  await page.getByRole("button", { name: "Confirm recovery of 2" }).click();
  await expect(page.getByRole("status").getByText("2 retries queued (queued).")).toBeVisible();
  await expect(page.getByText("Retry recovery: 0 eligible; 3 prior outcomes preserved in recovery history.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Recover blocked retry batch (0)" })).toBeDisabled();
  expect(state.wasRecovered()).toBe(true);
  expect(state.recoveryRequests()).toBe(1);
});

test("blocked retry recovery surfaces a server error without claiming success", async ({ page }) => {
  const state = await setup(page, { live: true, recovery: "error" });
  await page.goto("/global-challenges");
  await page.getByRole("button", { name: "Recover blocked retry batch (2)" }).click();
  expect(state.recoveryRequests()).toBe(0);
  await page.getByRole("button", { name: "Confirm recovery of 2" }).click();
  await page.getByRole("button", { name: "Keep stopped" }).click();
  await expect(page.getByRole("alert").getByText(/Recovery failed: 409:.*Retry batch recovery was rejected/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Recover blocked retry batch (2)" })).toBeEnabled();
  expect(state.wasRecovered()).toBe(false);
  expect(state.recoveryRequests()).toBe(1);
});

test("ambiguous retry outcomes cannot be recovered", async ({ page }) => {
  const state = await setup(page, { live: true, recovery: "ambiguous" });
  await page.goto("/global-challenges");
  await expect(page.getByText("An ambiguous retry outcome requires separate review; recovery is unavailable.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Recover blocked retry batch (2)" })).toBeDisabled();
  expect(state.recoveryRequests()).toBe(0);
});

for (const [category, label, nextStep] of [
  ["rate_limited", "Rate limited", "Check Zoho sending limits"],
  ["authentication_failed", "Authentication failed", "Check the Zoho account"],
  ["recipient_rejected", "Recipient rejected", "Review the recipient account"],
  ["network_timeout", "Network timeout", "Check mail-server connectivity"],
  ["private-recipient@example.invalid", "Unknown mail-server outcome", "Review Zoho mail logs privately"],
]) {
  test(`campaign explains ${category} without displaying raw details`, async ({ page }) => {
    const state = await setup(page, { live: true, recovery: "ambiguous", category });
    await page.goto("/global-challenges");
    await expect(page.getByText(`Latest original email issue: ${label}.`)).toBeVisible();
    await expect(page.getByText(`Latest retry issue: ${label}.`)).toBeVisible();
    await expect(page.getByText(nextStep, { exact: false }).first()).toBeVisible();
    await expect(page.getByText(/not that it reached an inbox/)).toBeVisible();
    await expect(page.getByText(/Uncertain outcomes are never resent automatically/)).toBeVisible();
    await expect(page.getByText(/private-recipient@/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Recover blocked retry batch (2)" })).toBeDisabled();
    expect(state.recoveryRequests()).toBe(0);
  });
}