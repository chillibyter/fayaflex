import { test, expect, type Page } from "playwright/test";
import type { SyncOutcome, SyncProvider } from "../lib/sync-status";

const accountA = "celebration-viewer";
const accountB = "celebration-other-viewer";
async function mockHome(page: Page) {
  const state = { userId: accountA, writes: [] as string[], outcome: "data_synced", autoUploads: 0 };
  await page.addInitScript(ids => {
    for (const id of ids) {
      localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
      localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
      localStorage.setItem(`fayaflex_pulse_setup_dismissed_${id}`, "true");
    }
    Object.defineProperty(window, "umami", { value: { track() {} } });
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
    if (path === "/api/devices") return reply([{
      provider: "garmin_connect", isConnected: true, lastSyncAt: new Date().toISOString(),
    }]);
    if (path === "/api/garmin/status") return reply({ enabled: true });
    if (path === "/api/devices/sync") {
      state.autoUploads++;
      return reply({ synced: state.autoUploads === 1 ? 1 : 0 });
    }
    if (path === "/api/garmin/sync") return state.outcome === "failed"
      ? reply({ message: "private error" }, 503)
      : reply({ synced: state.outcome === "data_synced" ? 1 : 0 });
    if (path === "/api/stakes/active") return reply(null);
    if (path === "/api/team-feed") return reply({ items: [], nextCursor: null });
    if (path === "/api/workout-share-candidates") return reply({ candidate: null });
    if (path === "/api/feed/top-burner-today") return reply({ userId: null, calories: 0 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    return reply([]);
  });
  return state;
}

async function begin(page: Page, provider: SyncProvider = "apple_health", userId = accountA, at?: number) {
  await page.evaluate(async args => {
    const path = "/src/lib/sync-status.ts";
    const module = await import(/* @vite-ignore */ path);
    const fixture = window as unknown as { celebrationFinish: (outcome: SyncOutcome, at?: number) => void };
    fixture.celebrationFinish = module.beginSyncStatus(args.userId, args.provider, args.at);
  }, { provider, userId, at });
}
async function finish(page: Page, outcome: SyncOutcome, at?: number) {
  await page.evaluate(({ outcome, at }) => {
    (window as unknown as { celebrationFinish: (outcome: SyncOutcome, at?: number) => void }).celebrationFinish(outcome, at);
  }, { outcome, at });
}
async function ready(page: Page) {
  await page.goto("/");
  await expect(page.getByTestId("link-sync-status")).toHaveAccessibleName("Review sync status");
}

test("only confirmed success announces honestly, dismisses by keyboard and never duplicates", async ({ page }) => {
  const state = await mockHome(page);
  await ready(page);
  const toast = page.getByTestId("sync-celebration-toast");
  for (const outcome of ["no_new_data", "failed", "interrupted"] as const) {
    await begin(page);
    await finish(page, outcome);
    await expect(toast).toHaveCount(0);
  }
  await begin(page);
  await finish(page, "data_synced");
  await expect(toast).toContainText("FayaFlex received your Apple Health upload");
  await expect(toast).toContainText("doesn’t confirm every calorie or workout");
  await expect(toast.locator("..")).toHaveAttribute("aria-live", "polite");
  const dismiss = toast.getByRole("button", { name: "Dismiss sync confirmation" });
  await dismiss.focus();
  await page.keyboard.press("Enter");
  await expect(toast).toHaveCount(0);
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  await page.getByTestId("link-sync-status").click();
  await expect(page).toHaveURL(/\/track\?tab=devices$/);
  await expect(toast).toHaveCount(0);
  expect(state.writes).toEqual([]);
});

test("expired and hidden successes do not replay; foreground success auto-dismisses", async ({ page }) => {
  await mockHome(page);
  await ready(page);
  await page.clock.install();
  const toast = page.getByTestId("sync-celebration-toast");
  await begin(page, "apple_health", accountA, Date.now() - 6 * 60_000);
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await begin(page);
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  await begin(page);
  await finish(page, "data_synced");
  await expect(toast).toBeVisible();
  await page.clock.fastForward(10_001);
  await expect(toast).toHaveCount(0);
});

test("account switch clears visible toast and rejects late old-account results", async ({ page }) => {
  const state = await mockHome(page);
  await ready(page);
  const toast = page.getByTestId("sync-celebration-toast");
  await begin(page);
  await finish(page, "data_synced");
  await expect(toast).toBeVisible();
  await begin(page, "garmin_connect");
  state.userId = accountB;
  await page.evaluate(async () => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"], exact: true });
  });
  await expect(toast).toHaveCount(0);
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  await begin(page, "android_health", accountB);
  await finish(page, "data_synced");
  await expect(toast).toContainText("Health Connect upload");
  expect(state.writes).toEqual([]);
});

test("real Garmin manual action has one success toast; no-data and failure recovery remain", async ({ page }) => {
  const state = await mockHome(page);
  await ready(page);
  await page.getByTestId("link-sync-status").click();
  const sync = page.getByTestId("button-garmin-sync");
  const toast = page.getByTestId("sync-celebration-toast");
  await sync.click();
  await expect(toast).toHaveCount(1);
  await expect(toast).toContainText("Garmin Connect upload");
  await expect(page.getByText("Synced!", { exact: true })).toHaveCount(0);
  await toast.getByRole("button", { name: "Dismiss sync confirmation" }).click();
  state.outcome = "no_new_data";
  await sync.click();
  await expect(page.getByText("No new Garmin data", { exact: true })).toBeVisible();
  await expect(toast).toHaveCount(0);
  state.outcome = "failed";
  await sync.click();
  await expect(page.getByText("Sync failed", { exact: true })).toBeVisible();
  await expect(toast).toHaveCount(0);
  expect(state.writes).toEqual(Array(3).fill("POST /api/garmin/sync"));
});

test("real automatic full/today hooks celebrate acknowledged upload, not empty result; native haptic is foreground-only", async ({ page }) => {
  const state = await mockHome(page);
  await page.route(/\/@capacitor_(app|haptics)\.js/, route => route.fulfill({
    contentType: "application/javascript",
    body: route.request().url().includes("@capacitor_app")
      ? `export const App = {
          getState: async () => ({ isActive: true }),
          addListener: async (name, listener) => {
            window.nativeStateListeners ??= [];
            if (name === "appStateChange") window.nativeStateListeners.push(listener);
            return { remove: async () => {} };
          }
        };`
      : `export const NotificationType = { Success: "SUCCESS" };
         export const ImpactStyle = { Light: "LIGHT" };
         export const Haptics = {
           notification: async ({type}) => { (window.celebrationHaptics ??= []).push(type); }
         };`,
  }));
  await ready(page);
  // Test-only plugin/service doubles. No production bypass, real health reads,
  // authenticated-user injection or unmocked upload is used.
  await page.evaluate(async () => {
    const autoPath = "/src/hooks/use-auto-health-sync.ts";
    const autoSource = await (await fetch(autoPath)).text();
    const dependency = async (source: string, name: string) => {
      const url = source.match(new RegExp(`from "([^"]*${name}\\.js[^"]*)"`))?.[1];
      if (!url) throw new Error(`Missing transformed test dependency: ${name}`);
      return import(/* @vite-ignore */ url);
    };
    const { Capacitor } = await dependency(autoSource, "@capacitor_core");
    const servicePath = "/src/lib/healthService.ts";
    const { healthService } = await import(/* @vite-ignore */ servicePath);
    const fixture = window as unknown as {
      celebrationHaptics: string[];
      nativeStateListeners: Array<(state: { isActive: boolean }) => void>;
    };
    fixture.celebrationHaptics = [];
    fixture.nativeStateListeners = [];
    Capacitor.isNativePlatform = () => true;
    Capacitor.isPluginAvailable = (name: string) => name === "Haptics";
    healthService.isAvailable = async () => true;
    healthService.getProviderName = async () => "apple_health";
    healthService.getHealthData = async () => [{ date: "2026-01-02" }];
    healthService.getDetailedWorkouts = async () => [];
    // Avoid carrying an unrelated local automatic-sync cooldown into the fixture.
    localStorage.removeItem("ufc_last_auto_sync");
  });
  state.userId = accountB;
  await page.evaluate(async () => {
    const path = "/src/lib/queryClient.ts";
    const { queryClient } = await import(/* @vite-ignore */ path);
    await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"], exact: true });
  });
  await expect.poll(() => state.autoUploads).toBe(2);
  const toast = page.getByTestId("sync-celebration-toast");
  await expect(toast).toContainText("Apple Health upload");
  const haptics = () => page.evaluate(() => (window as unknown as { celebrationHaptics: string[] }).celebrationHaptics);
  expect(await haptics()).toEqual(["SUCCESS"]);
  await toast.getByRole("button", { name: "Dismiss sync confirmation" }).click();
  await begin(page, "apple_health", accountB);
  await page.evaluate(() => {
    const fixture = window as unknown as { nativeStateListeners: Array<(state: { isActive: boolean }) => void> };
    fixture.nativeStateListeners.forEach(listener => listener({ isActive: false }));
  });
  await finish(page, "data_synced");
  await expect(toast).toHaveCount(0);
  expect(await haptics()).toEqual(["SUCCESS"]);
  expect(state.writes).toEqual(Array(2).fill("POST /api/devices/sync"));
});

test("both themes fit 320/390, respect reduced motion and retain a 44px dismiss target", async ({ page }) => {
  const state = await mockHome(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await ready(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await begin(page, "garmin_connect");
      await finish(page, "data_synced");
      const toast = page.getByTestId("sync-celebration-toast");
      await expect(toast).toBeVisible();
      const bounds = (await toast.boundingBox())!;
      expect(bounds.x).toBeGreaterThanOrEqual(0);
      expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
      expect(await toast.evaluate(el => getComputedStyle(el).animationName)).toBe("none");
      const dismiss = toast.getByRole("button", { name: "Dismiss sync confirmation" });
      const target = (await dismiss.boundingBox())!;
      expect(target.width).toBeGreaterThanOrEqual(44);
      expect(target.height).toBeGreaterThanOrEqual(44);
      await page.screenshot({ path: `/tmp/sync-celebration-${theme}-${width}.png` });
      await dismiss.click();
    }
  }
  expect(state.writes).toEqual([]);
});
