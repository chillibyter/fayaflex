import { test, expect, type Page } from "playwright/test";
import { createRequire } from "node:module";
import { gunzipSync } from "node:zlib";
const require = createRequire(import.meta.url);
const captured = new WeakMap<Page, any[]>();

async function prepareSDK(page: Page) {
  return page.evaluate(async () => {
    const path = (await (await fetch("/verification-entry")).json()).path;
    const probe = await import(/* @vite-ignore */ path);
    (window as any).transportProbe = probe;
    return probe.prepare();
  });
}

test.beforeEach(async ({ page, context }, info) => {
  const events: any[] = [];
  captured.set(page, events);
  // Applies to imported UI scenarios too. No analytics, mail, auth or other
  // third-party traffic is permitted to leave this isolated browser.
  await context.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:4173") return route.continue();
    if (url.hostname.endsWith(".posthog.com")) {
      const buffer = route.request().postDataBuffer();
      if (buffer) {
        try {
          const text = (buffer[0] === 31 && buffer[1] === 139 ? gunzipSync(buffer) : buffer).toString();
          const parsed = JSON.parse(text);
          events.push(...(Array.isArray(parsed) ? parsed : parsed.batch || [parsed]).filter((entry: any) => entry.event));
        } catch { /* UI scenarios may use SDK compression; transport probe disables it. */ }
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: '{"status":1}' });
    }
    return route.abort("blockedbyclient");
  });
  const goto = page.goto.bind(page);
  page.goto = async (...args) => {
    // This fixture reloads immediately after observing the mocked server write.
    // Wait for the asynchronous analytics request too, rather than aborting it
    // with a test-induced navigation. No wait is added to production app code.
    if (info.title.startsWith("a failed activity save") &&
        String(args[0]) === "/feed" && page.url().includes("/track")) {
      await expect.poll(() => events.filter(event => event.event === "activity_logged").length).toBe(1);
    }
    const response = await goto(...args);
    await prepareSDK(page);
    return response;
  };
  const reload = page.reload.bind(page);
  page.reload = async (...args) => {
    const response = await reload(...args);
    await prepareSDK(page);
    return response;
  };
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== "passed" || info.title.includes("production transport")) return;
  const title = info.title;
  const family = title.includes("password signup") ? "signup"
    : /manual activity|failed activity save/.test(title) ? "activity_logged"
    : title.includes("saved challenge") ? "challenge_created"
    : title.includes("confirmed stake") ? "stake_set"
    : /individual entry|entry failure/.test(title) ? "challenge_joined"
    : /prefill|failed sharing/.test(title) ? "post_created"
    : title.includes("human reactions") ? "reaction_added" : null;
  if (family) {
    const count = () => captured.get(page)!.filter(event => event.event === family).length;
    if (family === "reaction_added") await expect.poll(count).toBeGreaterThan(0);
    else await expect.poll(count).toBe(1);
    for (const event of captured.get(page)!.filter(event => event.event === family))
      expect(event.properties.environment).toBe("production");
  }
});

async function openProbe(page: Page) {
  await page.route("**/api/**", route => route.fulfill({ status: 401, contentType: "application/json", body: "{}" }));
  await page.goto("/");
  const path = await page.evaluate(async () => (await (await fetch("/verification-entry")).json()).path);
  const settings = await page.evaluate(async path => {
    const probe = await import(/* @vite-ignore */ path);
    (window as any).transportProbe = probe;
    return probe.prepare();
  }, path);
  expect(settings).toEqual({ production: true, autocapture: false, recordingDisabled: true, personProfiles: "never" });
  expect(await page.locator('script[type="module"]').first().getAttribute("src")).toMatch(/^\/assets\/.*\.js$/);
  return captured.get(page)!;
}

test("production transport delivers all ten mapped families with private properties removed", async ({ page }) => {
  const events = await openProbe(page);
  const cases = [
    ["auth_completed", { method: "password", intent: "signup" }, "signup"],
    ["health_connected", { provider: "garmin_connect" }, "health_connect"],
    ["activity_logged", { source: "manual" }, "activity_logged"],
    ["post_created", { location: "team_feed" }, "post_created"],
    ["reaction_added", { reaction: "fire", location: "team_feed" }, "reaction_added"],
    ["health_sync_completed", { provider: "garmin_connect" }, "sync_success"],
    ["health_sync_failed", { reason: "upload_failed" }, "sync_fail"],
    ["challenge_created", { role: "owner", location: "challenge" }, "challenge_created"],
    ["global_challenge_entry_succeeded", { entry_type: "individual" }, "challenge_joined"],
    ["stake_set", { location: "stake" }, "stake_set"],
  ];
  await page.evaluate(cases => {
    for (const [name, properties] of cases) {
      (window as any).transportProbe.outcome(name, { ...properties as object,
        email: "private@example.test", userId: "private-member", calories: 999, title: "Private title" });
    }
  }, cases);
  await expect.poll(() => events.length).toBe(10);
  expect(events.map(event => event.event).sort()).toEqual(cases.map(entry => entry[2]).sort());
  const allowed = new Set(["token", "distinct_id", "schema_version", "environment", "instrumentation_test",
    "$process_person_profile", "$geoip_disable", "method", "provider", "source", "location", "outcome", "reason", "role", "entry_type", "reaction"]);
  for (const event of events) {
    expect(event.properties).toMatchObject({ environment: "production", schema_version: "pulse_v1",
      instrumentation_test: false, $process_person_profile: false, $geoip_disable: true });
    expect(typeof event.properties.distinct_id).toBe("string");
    expect(Object.keys(event.properties).every(key => allowed.has(key))).toBe(true);
  }
  expect(JSON.stringify(events)).not.toMatch(/private@example|private-member|Private title/);
  await page.evaluate(() => {
    for (const name of ["auth_started", "auth_failed", "global_challenge_entry_failed", "reaction_removed"])
      (window as any).transportProbe.outcome(name, {});
    (window as any).transportProbe.outcome("health_sync_no_data", { provider: "garmin_connect" });
  });
  await expect.poll(() => events.length).toBe(11);
  expect(events.at(-1).properties.outcome).toBe("no_new_data");
  expect(events.find(event => event.event === "sync_success").properties.outcome).toBe("data_synced");
  expect(await page.evaluate(() => (window as any).transportProbe.developmentHookIsBlocked())).toBe(true);
});

test("production transport strips SDK metadata and drops unapproved SDK events", async ({ page }) => {
  const events = await openProbe(page);
  await page.evaluate(() => (window as any).transportProbe.sdkNoise());
  await expect.poll(() => events.length).toBe(1);
  expect(events[0].event).toBe("signup");
  expect(events[0].properties.instrumentation_test).toBe(false);
  for (const key of ["email", "calories", "$set", "$current_url", "verification_run"])
    expect(events[0].properties[key]).toBeUndefined();
});

test("production transport observes health connection and sync outcomes from the compiled device screen", async ({ page }) => {
  let fail = true;
  let synced = 1;
  const id = "production-health-fixture";
  await page.addInitScript(id => {
    for (const prefix of ["onboarding_seen", "profile_gate_complete", "activation_deferred"])
      localStorage.setItem(`fayaflex_${prefix}_${id}`, "true");
  }, id);
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/user") {
      // bootstrap waits for auth: configure only the isolated SDK before the
      // mounted navigation consumes the one-time OAuth callback marker.
      await prepareSDK(page);
      return reply({ id, username: "fixture", firstName: "Fixture", townId: "fixture-town" });
    }
    if (path === "/api/garmin/status") return reply({ enabled: true });
    if (path === "/api/devices") return reply([{ provider: "garmin_connect", isConnected: true, lastSyncAt: null }]);
    if (path === "/api/garmin/sync") return fail ? reply({ message: "Private failure" }, 503) : reply({ synced });
    if (path === "/api/activation/progress") return reply({ hasMeaningfulActivity: true, healthConnected: true, teamJoined: true });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    return reply([]);
  });
  const events = captured.get(page)!;
  await page.goto("/track?tab=devices&garmin_connected=1");
  await expect.poll(() => events.filter(event => event.event === "health_connect").length).toBe(1);
  const sync = page.getByTestId("button-garmin-sync");
  await sync.click();
  await expect.poll(() => events.filter(event => event.event === "sync_fail").length).toBe(1);
  expect(events.filter(event => event.event === "sync_success")).toHaveLength(0);
  fail = false;
  await sync.click();
  await expect.poll(() => events.filter(event => event.event === "sync_success").length).toBe(1);
  synced = 0;
  await expect(sync).toBeEnabled();
  await sync.click();
  await expect.poll(() => events.filter(event => event.event === "sync_success").length).toBe(2);
  expect(events.filter(event => event.event === "sync_success").map(event => event.properties.outcome)).toEqual(["data_synced", "no_new_data"]);
  expect(events.filter(event => event.event === "health_connect")).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain("Private failure");
});

test.describe("compiled signup and activity", () => { require("../e2e/activation.spec"); });
test.describe("compiled challenge creation and entry", () => { require("../e2e/journey-challenge.spec"); });
test.describe("compiled stake creation", () => { require("../../client/src/tests/e2e/stake-templates.spec"); });
test.describe("compiled feed sharing", () => { require("../e2e/workout-composer.spec"); });
test.describe("compiled reactions", () => { require("../e2e/team-feed.spec"); });
