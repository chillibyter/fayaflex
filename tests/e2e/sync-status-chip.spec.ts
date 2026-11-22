import { test, expect, type Page } from "playwright/test";
import type { SyncOutcome, SyncProvider } from "../../client/src/lib/sync-status";

const accountA = "sync-chip-viewer";
const accountB = "sync-chip-other-viewer";
const connected = (provider: SyncProvider) => ({
  id: `fixture-${provider}`, provider, isConnected: true,
  // Deliberately recent: connection timestamps must never imply successful reads.
  lastSyncAt: new Date().toISOString(),
});

async function mockHome(page: Page) {
  const state = {
    userId: accountA,
    devices: [] as unknown,
    failDevices: false,
    holdDevices: false,
    deviceReads: [] as string[],
    releaseDevices: [] as Array<() => void>,
    writes: [] as string[],
  };
  await page.addInitScript(ids => {
    for (const id of ids) {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
      localStorage.setItem(`fayaflex_pulse_setup_dismissed_${id}`, "true");
    }
    Object.defineProperty(window, "umami", { configurable: false, value: { track() {} } });
  }, [accountA, accountB]);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (request.method() !== "GET") state.writes.push(`${request.method()} ${path}`);
    if (path === "/api/auth/user") return reply({
      id: state.userId, username: `fixture-${state.userId}`, firstName: "Alex",
      lastName: "Vale", townId: "fixture-town",
    });
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2,
    });
    if (path === "/api/devices") {
      state.deviceReads.push(state.userId);
      if (state.holdDevices) await new Promise<void>(resolve => state.releaseDevices.push(resolve));
      return state.failDevices
        ? reply({ message: "private source error" }, 503)
        : reply(state.devices);
    }
    if (path === "/api/stakes/active") return reply(null);
    if (path === "/api/team-feed") return reply({ items: [], nextCursor: null });
    if (path === "/api/workout-share-candidates") return reply({ candidate: null });
    if (path === "/api/feed/top-burner-today") return reply({ userId: null, calories: 0 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    return reply([]);
  });
  return state;
}

// This is the existing DEV module, not a new endpoint, auth override or native
// sync stub. Only the real in-memory observation API is exercised.
async function begin(page: Page, provider: SyncProvider, userId = accountA) {
  await page.evaluate(async ({ provider, userId }) => {
    const path = "/src/lib/sync-status.ts";
    const module = await import(/* @vite-ignore */ path);
    const fixture = window as unknown as {
      syncChipFixtures?: Record<string, (outcome: SyncOutcome) => void>;
    };
    fixture.syncChipFixtures ??= {};
    fixture.syncChipFixtures[`${userId}:${provider}`] = module.beginSyncStatus(userId, provider);
  }, { provider, userId });
}

async function finish(page: Page, provider: SyncProvider, outcome: SyncOutcome, userId = accountA) {
  await page.evaluate(({ provider, outcome, userId }) => {
    const fixture = window as unknown as {
      syncChipFixtures: Record<string, (outcome: SyncOutcome) => void>;
    };
    fixture.syncChipFixtures[`${userId}:${provider}`](outcome);
  }, { provider, outcome, userId });
}

async function refreshDevices(page: Page, userId = accountA) {
  await page.evaluate(async userId => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    await queryClient.invalidateQueries({ queryKey: ["/api/devices", "sync-status", userId], exact: true });
  }, userId);
}

test("loading stays honest and the connected-source link has an accessible description and 44px target", async ({ page }) => {
  const state = await mockHome(page);
  state.holdDevices = true;
  await page.goto("/");
  const chip = page.getByTestId("sync-status-chip");
  const link = chip.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Checking sync status...");
  await expect(link).toHaveAccessibleDescription(/This check does not start a sync/);
  await expect(link).toHaveAttribute("href", "/track?tab=devices");
  await expect(link).toHaveAttribute("title", /Checking sync status.*does not start a sync/);
  const bounds = await link.boundingBox();
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  expect(bounds!.width).toBeGreaterThanOrEqual(44);
  await expect.poll(() => state.releaseDevices.length).toBeGreaterThan(0);
  state.holdDevices = false;
  for (const release of state.releaseDevices.splice(0)) release();
  await expect(link).toHaveAccessibleName("Connect health data");
  await expect(link).toHaveAccessibleDescription(/No health source is connected/);
  expect(state.writes).toEqual([]);
});

test("a connection timestamp is not confirmation; malformed provider and boolean values are unavailable", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("apple_health")];
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await expect(link).toHaveAccessibleDescription(/Connection timestamps are not proof/);
  for (const devices of [
    [{ provider: "unsupported_source", isConnected: true }],
    [{ provider: "apple_health", isConnected: "true" }],
    { devices: [] },
  ]) {
    state.devices = devices;
    await refreshDevices(page);
    await expect(link).toHaveAccessibleName("Sync status unavailable");
    await expect(link).toHaveAttribute("href", "/track?tab=devices");
  }
  expect(state.writes).toEqual([]);
});

test("device-query failure overrides cached successful observations without exposing raw errors", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("apple_health")];
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "apple_health");
  await finish(page, "apple_health", "data_synced");
  await expect(link).toHaveAccessibleName("Apple Health sync confirmed");
  state.failDevices = true;
  await refreshDevices(page);
  await expect(link).toHaveAccessibleName("Sync status unavailable");
  await expect(link).toHaveAccessibleDescription(/could not be checked/);
  await expect(page.locator("body")).not.toContainText("private source error");
  state.failDevices = false;
  await refreshDevices(page);
  await expect(link).toHaveAccessibleName("Apple Health sync confirmed");
});

test("session observations expose syncing, provider-confirmed success, no-data and failure with polite status", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("apple_health")];
  await page.goto("/");
  const chip = page.getByTestId("sync-status-chip");
  const link = chip.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "apple_health");
  await expect(link).toHaveAccessibleName("Syncing Apple Health…");
  await expect(chip.locator(".pulse-chip")).toHaveClass(/pulse-chip--live-pulse/);
  await expect(chip.getByRole("status")).toHaveAttribute("aria-live", "polite");
  await finish(page, "apple_health", "data_synced");
  await expect(link).toHaveAccessibleName("Apple Health sync confirmed");
  await expect(link).toHaveAccessibleDescription(/does not verify that every calorie or workout was read/);
  await expect(chip.locator(".pulse-chip")).toHaveClass(/pulse-chip--brand/);
  await begin(page, "apple_health");
  await finish(page, "apple_health", "no_new_data");
  await expect(link).toHaveAccessibleName("Apple Health · no new data");
  await expect(link).toHaveAccessibleDescription(/does not prove permission was denied/);
  await begin(page, "apple_health");
  await finish(page, "apple_health", "failed");
  await expect(link).toHaveAccessibleName("Apple Health needs attention");
  await expect(chip.locator(".pulse-chip")).toHaveClass(/pulse-chip--flame/);
  expect(state.writes).toEqual([]);
});

test("another provider's newer success cannot mask an unresolved failure", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("apple_health"), connected("garmin_connect")];
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "apple_health");
  await finish(page, "apple_health", "failed");
  await begin(page, "garmin_connect");
  await expect(link).toHaveAccessibleName("Syncing Garmin Connect…");
  await finish(page, "garmin_connect", "data_synced");
  await expect(link).toHaveAccessibleName("Apple Health needs attention");
  await begin(page, "apple_health");
  await finish(page, "apple_health", "data_synced");
  await expect(link).toHaveAccessibleName("Apple Health sync confirmed");
});

test("the 30-second clock expires a hung attempt without inventing a failure", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-10-14T12:00:00Z") });
  const state = await mockHome(page);
  state.devices = [connected("android_health")];
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "android_health");
  await expect(link).toHaveAccessibleName("Syncing Health Connect…");
  await page.clock.fastForward(5 * 60_000 + 30_000);
  await expect(link).toHaveAccessibleName("Review sync status");
  await expect(page.getByTestId("sync-status-chip").locator(".pulse-chip")).not.toHaveClass(/live-pulse|flame/);
  expect(state.writes).toEqual([]);
});

test("account changes isolate observations, cached device data and late account requests", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("apple_health")];
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "apple_health");
  await finish(page, "apple_health", "data_synced");
  await expect(link).toHaveAccessibleName("Apple Health sync confirmed");
  state.holdDevices = true;
  const oldRefresh = refreshDevices(page);
  await expect.poll(() => state.releaseDevices.length).toBeGreaterThan(0);
  state.userId = accountB;
  // Re-fetch the actual mocked auth API. Do not inject an authenticated user.
  await page.evaluate(async () => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"], exact: true });
  });
  await expect.poll(() => state.deviceReads.includes(accountB)).toBe(true);
  await expect(link).toHaveAccessibleName("Checking sync status...");
  await begin(page, "apple_health", accountA);
  await finish(page, "apple_health", "failed", accountA);
  state.holdDevices = false;
  for (const release of state.releaseDevices.splice(0)) release();
  await oldRefresh;
  await expect(link).toHaveAccessibleName("Review sync status");
  await begin(page, "apple_health", accountB);
  await finish(page, "apple_health", "no_new_data", accountB);
  await expect(link).toHaveAccessibleName("Apple Health · no new data");
  expect(state.writes).toEqual([]);
});

test("keyboard opens the real devices tab without initiating a sync", async ({ page }) => {
  const state = await mockHome(page);
  await page.goto("/");
  const link = page.getByTestId("link-sync-status");
  await expect(link).toHaveAccessibleName("Connect health data");
  await link.focus();
  await expect(link).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/track\?tab=devices$/);
  await expect(page.getByRole("tab", { name: /Devices/i })).toHaveAttribute("data-state", "active");
  expect(state.writes.filter(path => path.includes("/devices/sync"))).toEqual([]);
});

test("source chip fits 320px and 390px in both themes with screenshot artifacts", async ({ page }) => {
  const state = await mockHome(page);
  state.devices = [connected("garmin_connect")];
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.setViewportSize({ width: 320, height: 844 });
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await begin(page, "garmin_connect");
    await finish(page, "garmin_connect", "no_new_data");
    const link = page.getByTestId("link-sync-status");
    await expect(link).toHaveAccessibleName("Garmin Connect · no new data");
    await expect(page.getByTestId("pulse-setup")).toHaveCount(0);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      const bounds = await link.boundingBox();
      const rankBounds = await page.getByTestId("card-pulse-team-rank").boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
      expect(bounds!.height).toBeGreaterThanOrEqual(44);
      expect(rankBounds!.y).toBeGreaterThanOrEqual(bounds!.y + bounds!.height);
      await page.screenshot({
        path: width === 390 ? `/tmp/sync-chip-${theme}.png` : `/tmp/sync-chip-${theme}-320.png`,
      });
    }
  }
});
