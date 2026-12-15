import { expect, test, type Page } from "playwright/test";

test.use({ serviceWorkers: "block" });

const endpoint = "/api/push-campaigns/prize-reminder";
const title = "Keep your watch charged. Keep moving!";
const message = "Keep your smartwatch charged and log or sync your calories daily in FayaFlex to stay in the running for the prize. Invite your friends to join and record qualifying activity—20 qualifying participants are needed to unlock the prize!";
const emptyCounts = () => ({ pending: 0, attempting: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 });
type Counts = ReturnType<typeof emptyCounts>;
type Options = {
  owner?: boolean;
  canManage?: boolean;
  status?: string;
  counts?: Partial<Counts>;
  statusError?: boolean;
  canResumePending?: boolean;
  approvalExpiresAt?: string | null;
  blockedReason?: string | null;
  sendOutcome?: "held" | "network" | "rejected" | "invalid";
  returnedTitle?: string;
  returnedBody?: string;
};

async function setup(page: Page, options: Options = {}) {
  const state = {
    statusRequests: 0,
    sendRequests: 0,
    statusError: Boolean(options.statusError),
    campaignStatus: options.status ?? "ready",
    counts: { ...emptyCounts(), ...options.counts },
    canSend: true,
    canResumePending: options.canResumePending ?? false,
    approvalExpiresAt: options.approvalExpiresAt ?? null,
    blockedReason: options.blockedReason ?? null,
    sendOutcome: options.sendOutcome,
  };
  let releaseSend = () => {};
  const sendGate = new Promise<void>(resolve => { releaseSend = resolve; });
  const response = () => ({
    campaignId: "october-2026-prize-reminder",
    title: options.returnedTitle ?? title,
    body: options.returnedBody ?? message,
    eligibleUsers: 2,
    eligibleDevices: 3,
    status: state.campaignStatus,
    counts: state.counts,
    canSend: state.canSend,
    canResumePending: state.canResumePending,
    approvalExpiresAt: state.approvalExpiresAt,
    blockedReason: state.blockedReason,
  });
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_push-test", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_push-test", "true");
    localStorage.setItem("fayaflex_activation_deferred_push-test", "true");
  });
  // Intercept every API request: no test can send notifications or write live data.
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    let status = 200;
    if (path === "/api/auth/user") {
      body = { id: "push-test", username: "PushTester", firstName: "Test", townId: "test-town", isPlatformOwner: options.owner !== false };
    } else if (path === "/api/global-challenges") {
      body = { challenges: [], canManage: options.canManage ?? options.owner !== false, currentUserId: "push-test" };
    } else if (path === endpoint) {
      expect(route.request().method()).toBe("GET");
      state.statusRequests++;
      status = state.statusError ? 503 : 200;
      body = state.statusError ? { message: "Status unavailable <img src=x onerror=alert(1)>" } : response();
    } else if (path === `${endpoint}/send`) {
      expect(route.request().method()).toBe("POST");
      expect(route.request().postDataJSON()).toEqual({ confirmation: "SEND_PRIZE_REMINDER" });
      state.sendRequests++;
      if (state.sendOutcome === "network") {
        // The request reached the server, but the browser never received its response.
        state.campaignStatus = "needs_review";
        state.counts.uncertain = 2;
        state.canSend = false;
        state.approvalExpiresAt = "2099-10-01T12:00:00.000Z";
        state.blockedReason = "uncertain_attempts_require_review";
        await route.abort("failed");
        return;
      }
      if (state.sendOutcome === "rejected") {
        status = 409;
        body = { message: "Provider configuration unavailable <script>alert('unsafe')</script>" };
      } else if (state.sendOutcome === "invalid") {
        // A 200 response without the agreed status contract is also an unknown outcome.
        body = { message: "Request received" };
      } else {
        if (state.sendOutcome === "held") await sendGate;
        if (state.canResumePending) {
          state.counts.sent += state.counts.pending;
          state.counts.pending = 0;
          state.campaignStatus = state.counts.uncertain ? "needs_review" : "completed";
          state.canResumePending = false;
        } else {
          state.campaignStatus = "sending";
          state.counts = { ...emptyCounts(), pending: 1, attempting: 1 };
        }
        state.canSend = false;
        state.approvalExpiresAt = "2099-10-01T12:00:00.000Z";
        body = response();
      }
    } else if (path.startsWith("/api/push-campaigns/december-join")) {
      // The separate Summer Challenge invitation card must never send from these tests.
      expect(route.request().method()).toBe("GET");
      body = { campaignId: "december-2026-native-join-invite-v1", title: "Join the FayaFlex Summer Challenge", body: "Invite",
        eligibleUsers: 0, eligibleDevices: 0, status: "production_only", counts: emptyCounts(), canSend: false,
        canResumePending: false, approvalExpiresAt: null, blockedReason: "production_only" };
    } else if (path === "/api/email-campaigns/october-announcement") {
      body = {
        id: "october-announcement", subject: "October challenge",
        scheduledAt: "2026-09-29T08:00:00.000Z", expiresAt: "2026-09-29T21:59:59.000Z",
        status: "completed", enabled: false, environment: "development",
        counts: { pending: 0, sending: 0, sent: 0, failed: 0, uncertain: 0, suppressed: 0 },
        retryCounts: { pending: 0, sending: 0, sent: 0, failed: 0, uncertain: 0, suppressed: 0, blocked: 0 },
        latestRetry: null, recovery: { eligibleCount: 0, historyCount: 0, inFlight: false, ambiguous: false }, lastError: null,
      };
    } else if (path === "/api/push-campaigns/october-announcement") {
      body = {
        id: "october-native-announcement", title: "October challenge",
        scheduledAt: "2026-09-29T08:00:00.000Z", expiresAt: "2026-09-29T21:59:59.000Z",
        status: "completed", enabled: false, environment: "development",
        counts: { pending: 0, sending: 0, attempting: 0, sent: 0, uncertain: 0, suppressed: 0 }, lastError: null,
      };
    }
    await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });
  return { state, releaseSend };
}

const card = (page: Page) => page.getByRole("region", { name: "Prize phone push reminder" });

test("platform owner sees exact message and registered audience, without automatic sending", async ({ page }) => {
  const { state } = await setup(page, { canManage: false });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/global-challenges");
  await expect(card(page).getByText(title, { exact: true })).toBeVisible();
  await expect(card(page).getByText(message, { exact: true })).toBeVisible();
  await expect(card(page).getByText("Audience: 2 users · 3 registered phone devices")).toBeVisible();
  await expect(card(page).getByText(/Registered devices do not guarantee notification permission or delivery/)).toBeVisible();
  await expect(card(page).getByText("Users with all active devices accepted 0", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
  await page.screenshot({ path: "/tmp/prize-push-owner.png", fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  expect(state.statusRequests).toBeGreaterThan(0);
  expect(state.sendRequests).toBe(0);
});

test("ordinary member never sees or queries reminder controls, even with canManage true", async ({ page }) => {
  const { state } = await setup(page, { owner: false, canManage: true });
  await page.goto("/global-challenges");
  await expect(page.getByText("No global challenges yet")).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  expect(state.statusRequests).toBe(0);
  expect(state.sendRequests).toBe(0);
});

test("preview uses returned content, not a hardcoded substitute", async ({ page }) => {
  await setup(page, { returnedTitle: "Returned campaign title", returnedBody: "Returned campaign body — unchanged." });
  await page.goto("/global-challenges");
  await expect(card(page).getByText("Returned campaign title", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Returned campaign body — unchanged.", { exact: true })).toBeVisible();
  await expect(card(page).getByText(title, { exact: true })).toHaveCount(0);
});

test("cancelling confirmation, refreshing and reloading never sends", async ({ page }) => {
  const { state } = await setup(page);
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Send prize phone reminder once?" })).toBeVisible();
  await expect(dialog.getByText(message, { exact: true })).toBeVisible();
  expect(state.sendRequests).toBe(0);
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const before = state.statusRequests;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect.poll(() => state.statusRequests).toBeGreaterThan(before);
  await page.reload();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
  expect(state.sendRequests).toBe(0);
});

test("explicit confirmation sends once, disables rapid submissions and refreshes pending to completed", async ({ page }) => {
  const { state, releaseSend } = await setup(page, { sendOutcome: "held" });
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).evaluate(button => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect.poll(() => state.sendRequests).toBe(1);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Starting send…" })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Prize phone push reminder", includeHidden: true })
    .getByRole("button", { name: "Refresh push status", includeHidden: true })).toBeDisabled();
  releaseSend();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(card(page).getByText("Users never attempted 1", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Users currently being attempted 1", { exact: true })).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  state.campaignStatus = "completed";
  state.counts = { ...emptyCounts(), sent: 1, skipped: 1 };
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByText("completed", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Users with all active devices accepted 1", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Users skipped 1", { exact: true })).toBeVisible();
  await expect(card(page).getByText(/phone delivery is not confirmed/)).toBeVisible();
  await page.reload();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  expect(state.sendRequests).toBe(1);
});

for (const status of ["pending_confirmation", "sending", "completed", "completed_with_errors", "needs_review", "expired"]) {
  test(`existing ${status} campaign cannot be resent even if canSend is inconsistent`, async ({ page }) => {
    const { state } = await setup(page, { status });
    await page.goto("/global-challenges");
    await expect(card(page).getByText(status.replace(/_/g, " "), { exact: true })).toBeVisible();
    await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
    if (status === "needs_review") await expect(card(page).getByText(/Some outcomes need review/)).toBeVisible();
    await card(page).getByRole("button", { name: "Refresh push status" }).click();
    expect(state.sendRequests).toBe(0);
  });
}

test("status failure displays server message as text; retry only fetches status", async ({ page }) => {
  const { state } = await setup(page, { statusError: true });
  await page.goto("/global-challenges");
  await expect(card(page).getByRole("alert").getByText("Status unavailable <img src=x onerror=alert(1)>", { exact: true })).toBeVisible();
  await expect(card(page).locator("img")).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  state.statusError = false;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
  expect(state.sendRequests).toBe(0);
});

test("lost send response refreshes unknown outcomes and never resends, including after reload", async ({ page }) => {
  const { state } = await setup(page, { sendOutcome: "network" });
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
  await expect(card(page).getByRole("alert").getByText(/Send outcome could not be confirmed. Do not resend/)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  state.statusError = true;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByText("Prize push status could not be loaded.")).toBeVisible();
  state.statusError = false;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByText("Users with unknown device outcomes 2", { exact: true })).toBeVisible();
  // An apparently ready response still has an existing approval: it must not unlock an initial send.
  state.campaignStatus = "ready";
  state.counts = emptyCounts();
  state.canSend = true;
  await page.reload();
  await expect(card(page).getByText(/A send request was already made in this session/)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  expect(state.sendRequests).toBe(1);
});

for (const sendOutcome of ["rejected", "invalid"] as const) {
  test(`${sendOutcome} send response is explicit, safe and never automatically retried`, async ({ page }) => {
    const { state } = await setup(page, { sendOutcome });
    await page.goto("/global-challenges");
    await card(page).getByRole("button", { name: "Send prize reminder" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
    const expected = sendOutcome === "rejected"
      ? "Provider configuration unavailable <script>alert('unsafe')</script>"
      : "The server returned an invalid push campaign status. Refresh status before taking any action.";
    await expect(card(page).getByRole("alert").getByText(expected, { exact: true })).toBeVisible();
    await expect(card(page).locator("script")).toHaveCount(0);
    await expect(card(page).getByText(/Send request accepted/)).toHaveCount(0);
    await card(page).getByRole("button", { name: "Refresh push status" }).click();
    await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
    await expect(card(page).getByText(/Fresh status confirms no campaign approval exists/)).toBeVisible();
    expect(state.sendRequests).toBe(1);
  });
}

test("definitive initial rejection stays locked until fresh GET, then permits separately confirmed retry", async ({ page }) => {
  const { state } = await setup(page, { sendOutcome: "rejected" });
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
  await expect(card(page).getByText(/Send outcome could not be confirmed/)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  state.statusError = true;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByText("Prize push status could not be loaded.")).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  state.statusError = false;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
  expect(state.sendRequests).toBe(1);
  state.sendOutcome = undefined;
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  expect(state.sendRequests).toBe(1);
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
  await expect(card(page).getByText(/Send request accepted/)).toBeVisible();
  expect(state.sendRequests).toBe(2);
});

test("fresh no-approval status after reload releases the initial request latch without autosending", async ({ page }) => {
  const { state } = await setup(page, { sendOutcome: "rejected" });
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
  await expect(card(page).getByText(/Send outcome could not be confirmed/)).toBeVisible();
  await page.reload();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeEnabled();
  expect(state.sendRequests).toBe(1);
});

test("pending-only resume needs separate confirmation, preserves unknown users and prevents concurrent resumes", async ({ page }) => {
  const { state, releaseSend } = await setup(page, {
    status: "pending_confirmation", counts: { pending: 1, uncertain: 1 }, canResumePending: true,
    approvalExpiresAt: "2099-10-01T12:00:00.000Z", sendOutcome: "held",
  });
  state.canSend = false;
  await page.goto("/global-challenges");
  const resume = card(page).getByRole("button", { name: "Resume never-attempted recipients", exact: true });
  await expect(resume).toBeEnabled();
  await resume.click();
  await expect(page.getByRole("dialog").getByText(/Unknown, attempting, accepted, rejected and skipped rows are not retried/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  expect(state.sendRequests).toBe(0);
  await resume.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm resume never-attempted" }).evaluate(button => {
    (button as HTMLButtonElement).click();
    (button as HTMLButtonElement).click();
  });
  await expect.poll(() => state.sendRequests).toBe(1);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Starting send…" })).toBeDisabled();
  releaseSend();
  await expect(card(page).getByText("Users with all active devices accepted 1", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Users with unknown device outcomes 1", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Users never attempted 0", { exact: true })).toBeVisible();
  await expect(resume).toBeDisabled();
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await expect(resume).toBeDisabled();
  expect(state.sendRequests).toBe(1);
});

test("an existing initial latch does not block fresh-authorized never-attempted resume", async ({ page }) => {
  const { state } = await setup(page, { sendOutcome: "network" });
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Send prize reminder" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm send once" }).click();
  await expect(card(page).getByText(/Send outcome could not be confirmed/)).toBeVisible();
  state.campaignStatus = "pending_confirmation";
  state.counts = { ...emptyCounts(), pending: 1, uncertain: 1 };
  state.canResumePending = true;
  state.blockedReason = null;
  state.sendOutcome = undefined;
  await card(page).getByRole("button", { name: "Refresh push status" }).click();
  await card(page).getByRole("button", { name: "Resume never-attempted recipients", exact: true }).click();
  expect(state.sendRequests).toBe(1);
  await page.getByRole("dialog").getByRole("button", { name: "Confirm resume never-attempted" }).click();
  await expect(card(page).getByText(/Resume request accepted/)).toBeVisible();
  expect(state.sendRequests).toBe(2);
});

for (const status of ["sending", "needs_review", "completed", "expired"]) {
  test(`${status}: attempting, terminal or expired rows cannot be resumed`, async ({ page }) => {
    const { state } = await setup(page, {
      status, counts: status === "sending" ? { pending: 1, attempting: 1 } : { pending: 1, uncertain: 1 },
      canResumePending: true, approvalExpiresAt: status === "expired" ? "2020-10-01T12:00:00.000Z" : "2099-10-01T12:00:00.000Z",
      blockedReason: status === "needs_review" ? "uncertain_attempts_require_review" : null,
    });
    state.canSend = false;
    await page.goto("/global-challenges");
    await expect(card(page).getByRole("button", { name: "Resume never-attempted recipients", exact: true })).toBeDisabled();
    if (status === "expired") await expect(card(page).getByText(/Approval expired. Never-attempted recipients cannot be resumed/)).toBeVisible();
    expect(state.sendRequests).toBe(0);
  });
}

test("approval expiry while confirmation is open disables resume without POST", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-01T12:00:00.000Z") });
  const { state } = await setup(page, {
    status: "pending_confirmation", counts: { pending: 2 }, canResumePending: true,
    approvalExpiresAt: "2026-10-01T12:00:02.000Z",
  });
  state.canSend = false;
  await page.goto("/global-challenges");
  await card(page).getByRole("button", { name: "Resume never-attempted recipients", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Confirm resume never-attempted" })).toBeEnabled();
  await page.clock.fastForward(2100);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Confirm resume never-attempted" })).toBeDisabled();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(card(page).getByText(/Approval expired/)).toBeVisible();
  expect(state.sendRequests).toBe(0);
});

test("production-only blockedReason is visible and forbids initial send and resume", async ({ page }) => {
  const { state } = await setup(page, {
    status: "production_only", blockedReason: "production_only", canResumePending: true,
  });
  await page.goto("/global-challenges");
  await expect(card(page).getByRole("alert").getByText(/production_only — Sending is available only on the production website/)).toBeVisible();
  await expect(card(page).getByRole("button", { name: "Send prize reminder" })).toBeDisabled();
  expect(state.sendRequests).toBe(0);
});