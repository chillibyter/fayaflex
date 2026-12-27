import { expect, test, type Page, type Route } from "playwright/test";

type JourneyEvent = { name: string; data?: Record<string, string | number | boolean> };

declare global {
  interface Window {
    __journeyEvents: JourneyEvent[];
    __googleCredential: (response: { credential?: string }) => Promise<void>;
    __appleOutcome: "cancel" | "complete";
  }
}

type ActivationState = {
  user: Record<string, unknown>;
  devices: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  teams: Array<Record<string, unknown>>;
  profilePatches: Array<Record<string, unknown>>;
  activityPosts: Array<Record<string, unknown>>;
  teamPosts: Array<Record<string, unknown>>;
  authenticated: boolean;
  loginPosts: Array<Record<string, unknown>>;
  registerPosts: Array<Record<string, unknown>>;
  loginFailures: number;
  registerFailures: number;
  socialFailures: number;
  socialPosts: Array<{ path: string; payload: Record<string, unknown> }>;
  passkeyVerifyPosts: Array<Record<string, unknown>>;
  profileFailures: number;
  activityFailures: number;
  hasMeaningfulActivity: boolean;
  activeTeammates: number;
  activityQualifiesForProgress: boolean;
  progressRequests: number;
  queryFailures: Array<"devices" | "activities" | "teams" | "activation/progress">;
  profileResponseMissingName: boolean;
};

function emptyActivationState(overrides: Partial<ActivationState> = {}): ActivationState {
  return {
    user: {
      id: "activation-test-user",
      username: "activation-tester",
      firstName: "Alex",
      lastName: null,
      townId: "test-town",
    },
    devices: [],
    activities: [],
    teams: [],
    profilePatches: [],
    activityPosts: [],
    teamPosts: [],
    authenticated: true,
    loginPosts: [],
    registerPosts: [],
    loginFailures: 0,
    registerFailures: 0,
    socialFailures: 0,
    socialPosts: [],
    passkeyVerifyPosts: [],
    profileFailures: 0,
    activityFailures: 0,
    hasMeaningfulActivity: false,
    activeTeammates: 0,
    activityQualifiesForProgress: true,
    progressRequests: 0,
    queryFailures: [],
    profileResponseMissingName: false,
    ...overrides,
  };
}

async function respond(route: Route, body: unknown, status = 200) {
  await route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

async function mockActivationApi(page: Page, state: ActivationState) {
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();

    if (path === "/api/login" || path === "/api/register") {
      const payload = request.postDataJSON();
      (path === "/api/login" ? state.loginPosts : state.registerPosts).push(payload);
      if (path === "/api/login" && state.loginFailures > 0) {
        state.loginFailures -= 1;
        await respond(route, { message: "Invalid credentials for private@example.test" }, 401);
        return;
      }
      if (path === "/api/register" && state.registerFailures > 0) {
        state.registerFailures -= 1;
        await respond(route, { message: "Could not create account for private@example.test" }, 500);
        return;
      }
      state.authenticated = true;
      await respond(route, state.user);
      return;
    }

    if (path === "/api/check-username") {
      await respond(route, { available: true });
      return;
    }

    if (path === "/api/passkey/login/start") {
      await respond(route, { challenge: "dGVzdC1jaGFsbGVuZ2U", allowCredentials: [] });
      return;
    }

    if (path === "/api/passkey/login/verify") {
      state.passkeyVerifyPosts.push(request.postDataJSON());
      state.authenticated = true;
      await respond(route, { verified: true, user: state.user });
      return;
    }

    if (path === "/api/auth/google" || path === "/api/auth/apple") {
      state.socialPosts.push({ path, payload: request.postDataJSON() });
      if (state.socialFailures > 0) {
        state.socialFailures -= 1;
        // A server message containing "cancel" is still a backend failure,
        // not a user dismissal of the provider popup.
        await respond(route, { message: "Private provider exchange was cancelled" }, 500);
        return;
      }
      state.authenticated = true;
      await respond(route, state.user);
      return;
    }

    if (path === "/api/auth/user") {
      if (!state.authenticated) {
        await respond(route, { message: "Unauthorized" }, 401);
        return;
      }
      if (method === "PATCH") {
        const payload = JSON.parse(request.postData() || "{}");
        state.profilePatches.push(payload);
        if (state.profileFailures > 0) {
          state.profileFailures -= 1;
          await respond(route, { message: "Could not save profile" }, 500);
          return;
        }
        if (state.profileResponseMissingName) {
          await respond(route, { ...state.user, firstName: null });
          return;
        }
        state.user = { ...state.user, ...payload };
      }
      await respond(route, state.user);
      return;
    }

    const queryName = path.slice("/api/".length);
    if (method === "GET" && state.queryFailures.some((name) => name === queryName)) {
      await respond(route, { message: "Could not load progress" }, 500);
      return;
    }

    if (path === "/api/activation/progress" && method === "GET") {
      state.progressRequests += 1;
      await respond(route, {
        // This is server-owned evidence, deliberately NOT inferred from the
        // presence of rows in /activities (which can be zero or pre-signup).
        hasMeaningfulActivity: state.hasMeaningfulActivity,
        healthConnected: state.devices.some(device => device.isConnected === true),
        teamJoined: state.teams.length > 0,
        activeTeammates: state.activeTeammates,
      });
      return;
    }

    if (path === "/api/devices") {
      await respond(route, state.devices);
      return;
    }

    if (path === "/api/activities") {
      if (method === "POST") {
        const payload = JSON.parse(request.postData() || "{}");
        state.activityPosts.push(payload);
        if (state.activityFailures > 0) {
          state.activityFailures -= 1;
          await respond(route, { message: "Could not save activity" }, 500);
          return;
        }
        state.activities.push({
          id: `activity-${state.activityPosts.length}`,
          ...payload,
        });
        // The fixture controls the server's on/after-signup eligibility rule;
        // zero entries never establish evidence, even on a successful save.
        if (state.activityQualifiesForProgress
          && ["calories", "steps", "duration"].some(key => Number(payload[key]) > 0)) {
          state.hasMeaningfulActivity = true;
        }
        await respond(route, state.activities.at(-1));
        return;
      }
      await respond(route, state.activities);
      return;
    }

    if (path === "/api/teams") {
      if (method === "POST") {
        const payload = JSON.parse(request.postData() || "{}");
        state.teamPosts.push(payload);
        state.teams.push({
          id: `team-${state.teamPosts.length}`,
          name: payload.name,
          description: payload.description ?? null,
          memberCount: 1,
        });
        await respond(route, state.teams.at(-1));
        return;
      }
      await respond(route, state.teams);
      return;
    }

    if (path === "/api/garmin/status") {
      await respond(route, { enabled: false });
      return;
    }

    // Home renders several unrelated, optional API panels. Keep those panels
    // quiet while this suite isolates the activation API contract.
    if (path === "/api/stakes/active") {
      await respond(route, null);
      return;
    }

    if (method === "GET") {
      await respond(route, []);
      return;
    }

    await respond(route, {});
  });
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__journeyEvents = JSON.parse(sessionStorage.getItem("test_journey_events") || "[]");
    Object.defineProperty(window, "umami", {
      configurable: false,
      value: {
        track(name: string, data?: Record<string, string | number | boolean>) {
          window.__journeyEvents.push({ name, data });
          sessionStorage.setItem("test_journey_events", JSON.stringify(window.__journeyEvents));
        },
      },
    });
  });
});

async function journeyEvents(page: Page, name?: string) {
  return page.evaluate((eventName) => window.__journeyEvents.filter(
    (event) => !eventName || event.name === eventName,
  ), name);
}

async function mockSocialSdks(page: Page) {
  // Keep the provider UI deterministic. These mocks exercise the application's
  // SDK callbacks and backend exchange, not the real provider credential flow.
  await page.addInitScript(() => {
    Object.defineProperty(window, "google", {
      value: {
        accounts: {
          id: {
            initialize({ callback }: { callback: Window["__googleCredential"] }) {
              window.__googleCredential = callback;
            },
            renderButton(container: HTMLElement, options: { click_listener: () => void }) {
              const button = document.createElement("button");
              button.type = "button";
              button.dataset.testid = "button-google-signin";
              button.textContent = "Continue with Google";
              button.onclick = options.click_listener;
              container.replaceChildren(button);
            },
          },
        },
      },
    });
    window.__appleOutcome = "cancel";
    Object.defineProperty(window, "AppleID", {
      value: {
        auth: {
          init() {},
          async signIn() {
            if (window.__appleOutcome === "cancel") throw { error: "popup_closed_by_user" };
            return { authorization: { id_token: "private-apple-credential" } };
          },
        },
      },
    });
  });
}

async function bypassTutorialAndProfile(page: Page, userId: string) {
  await page.addInitScript((id) => {
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
  }, userId);
}

test("a brand-new user completes tutorial and optional-profile setup before activation", async ({ page }) => {
  const state = emptyActivationState({
    user: {
      id: "brand-new-user",
      username: "brand-new-user",
      firstName: null,
      lastName: null,
      townId: null,
    },
  });
  await mockActivationApi(page, state);

  await page.goto("/");
  await expect(page.getByTestId("text-slide-title-welcome")).toBeVisible();
  expect(await journeyEvents(page, "activation_checklist_viewed")).toEqual([]);

  for (let step = 0; step < 4; step += 1) {
    await page.getByTestId("button-onboarding-next").click();
  }
  await expect(page.getByTestId("text-slide-title-getstarted")).toBeVisible();
  await page.getByTestId("button-onboarding-next").click();

  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeVisible();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toContainText("Your city is optional");
  expect(await journeyEvents(page, "activation_checklist_viewed")).toEqual([]);
  await page.getByTestId("input-gate-firstname").fill("Alex");
  await expect(page.getByTestId("input-gate-firstname")).toHaveValue("Alex");
  await page.getByTestId("button-skip-city-gate").click();

  await expect.poll(() => state.profilePatches).toEqual([{ firstName: "Alex" }]);
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
  // Home uses the Pulse strip; exercise the legacy presentation elsewhere.
  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await expect.poll(() => journeyEvents(page, "activation_checklist_viewed")).toEqual([
    { name: "activation_checklist_viewed", data: { presentation: "expanded" } },
  ]);

  // Keep the original Home reload coverage for the persisted profile gate.
  await page.goto("/");
  await page.reload();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  expect(await journeyEvents(page, "activation_checklist_viewed")).toHaveLength(1);
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("a solo user keeps a compact activation prompt after deferring it", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "solo-user", username: "solo-user", firstName: "Solo", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await page.getByTestId("button-defer-activation").click();
  await expect(page.getByTestId("button-open-activation")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("button-activation-log-activity")).toBeVisible();
  expect(await journeyEvents(page, "activation_checklist_viewed")).toEqual([
    { name: "activation_checklist_viewed", data: { presentation: "expanded" } },
    { name: "activation_checklist_viewed", data: { presentation: "compact" } },
  ]);
  expect(await journeyEvents(page, "activation_deferred")).toHaveLength(1);
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("logging positive manual activity completes activation and leaves a participation nudge until a teammate is active", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "manual-user", username: "manual-user", firstName: "Manual", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await page.getByTestId("button-activation-log-activity").click();

  await expect(page).toHaveURL(/\/track\?tab=manual$/);
  await expect(page.getByTestId("tab-manual-entry")).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();

  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("input-calories").fill("500");
  await page.getByTestId("button-submit-entry").click();

  await expect.poll(() => state.activityPosts).toHaveLength(1);
  expect(state.activityPosts[0]).toEqual(expect.objectContaining({
    calories: 500,
    steps: 0,
    source: "manual",
    date: expect.any(String),
  }));
  await expect.poll(() => state.hasMeaningfulActivity).toBe(true);
  // The activity write must trigger progress verification without a reload.
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together", {timeout:5000});
  await page.goto("/feed");
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("activation-checklist")).toContainText("No active teammate is recorded yet");
  await expect(page.getByTestId("button-activation-team-participation")).toContainText("Find your team");
  await page.getByTestId("button-activation-team-participation").click();
  await expect(page).toHaveURL(/\/team-selection$/);
  expect(state.teamPosts).toEqual([]);
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "log_activity", definition: "positive_activity_v2" } },
  ]);
  await page.reload();
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  expect(await journeyEvents(page, "activation_completed")).toHaveLength(1);
  state.activeTeammates = 1;
  await page.reload();
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  await expect.poll(() => state.progressRequests).toBeGreaterThan(0);
  expect(await journeyEvents(page, "activation_completed")).toHaveLength(1);
});

test("Home setup verifies all combinations, persists dismissal and recovers safely", async ({ page }) => {
  test.setTimeout(120_000);
  const state = emptyActivationState();
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  for (let mask = 0; mask < 8; mask++) {
    state.devices = mask & 1 ? [{ isConnected: true }] : [];
    state.teams = mask & 2 ? [{ id: "setup-team", name: "Setup team" }] : [];
    state.hasMeaningfulActivity = Boolean(mask & 4);
    await page.goto("/");
    const count = Number(Boolean(mask & 1)) + Number(Boolean(mask & 2)) + Number(Boolean(mask & 4));
    await expect(page.getByTestId("pulse-setup-count")).toHaveText(`${count} of 3`);
    await expect(page.getByTestId("activation-checklist")).toHaveCount(0);
    for (const [index, step] of ["health", "team", "workout"].entries()) {
      await expect(page.getByTestId(`pulse-setup-${step}`)).toHaveClass(mask & (1 << index) ? /--done/ : /pulse-setup__step(?!.*--done)/);
    }
    await expect(page.getByTestId("pulse-setup").getByRole("button", { name: /dismiss/i })).toHaveCount(mask === 7 ? 1 : 0);
    if (mask === 0) {
      await expect(page.getByTestId("pulse-setup-health")).toHaveAttribute("href", "/track?tab=devices");
      await expect(page.getByTestId("pulse-setup-team")).toHaveAttribute("href", "/team-selection");
      await expect(page.getByTestId("pulse-setup-workout")).toHaveAttribute("href", "/track?tab=manual");
      for (const theme of ["light", "dark"]) {
        await page.evaluate(value => { document.documentElement.dataset.theme = value; document.documentElement.classList.toggle("dark", value === "dark"); }, theme);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByTestId("pulse-setup").screenshot({ path: `/tmp/pulse-setup-${theme}.png` });
      }
    }
  }
  await page.getByTestId("pulse-setup").getByRole("button", { name: /dismiss/i }).click();
  await expect(page.getByTestId("pulse-setup")).toHaveCount(0);
  await page.reload();
  await expect.poll(() => state.progressRequests).toBeGreaterThan(8);
  await expect(page.getByTestId("pulse-setup")).toHaveCount(0);
  state.hasMeaningfulActivity = false;
  await page.reload();
  await expect(page.getByTestId("pulse-setup-count")).toHaveText("2 of 3");
  state.queryFailures = ["activation/progress"];
  await page.reload();
  await expect(page.getByTestId("pulse-setup").getByText(/couldn't verify/)).toBeVisible();
  await expect(page.getByTestId("pulse-setup-count")).toHaveCount(0);
  state.queryFailures = [];
  await page.getByRole("button", { name: "Check progress again" }).click();
  await expect(page.getByTestId("pulse-setup-count")).toHaveText("2 of 3");
});

test("Home setup isolates account dismissal and handles unavailable storage", async ({ page }) => {
  const state = emptyActivationState({
    devices: [{ isConnected: true }],
    teams: [{ id: "setup-team", name: "Setup team" }],
    hasMeaningfulActivity: true,
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_pulse_setup_dismissed_other-user", "true");
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key.startsWith("fayaflex_pulse_setup_dismissed_")) throw new Error("Storage unavailable");
      return original.call(this, key, value);
    };
  });
  await page.goto("/");
  await expect(page.getByTestId("pulse-setup-count")).toHaveText("3 of 3");
  await page.getByTestId("pulse-setup-dismiss").click();
  await expect(page.getByTestId("pulse-setup").getByRole("alert")).toContainText("could not be saved");
  await expect(page.getByTestId("pulse-setup-dismiss")).toBeVisible();
});

test("Activation report shows scoped counts and hides them after revoked access", async ({ page }) => {
  const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  let status = 200;
  let body: unknown = {
    asOf: "2026-11-21T12:00:00.000Z", cohortFrom: "2026-10-21T12:00:00.000Z",
    cohortTo: "2026-11-20T12:00:00.000Z", observationHours: 24, source: "posthog",
    counts: { signups: 20, connected: 10, manual: 12, connectedManual: 4 },
  };
  await page.route("**/api/admin/activation", route => respond(route, body, status));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/admin/activation");
    const table = page.getByRole("table");
    await expect(table.getByRole("row", { name: /1. Password signup/ })).toContainText("20");
    await expect(table.getByRole("row", { name: /2. Health connection/ })).toContainText("50%");
    await expect(table.getByRole("row", { name: /3. Manual save/ })).toContainText("20%");
    await expect(page.getByText("60%", { exact: true })).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/pulse-activation-${theme}.png`, fullPage: true });
  }
  status = 403; body = { message: "private upstream detail" };
  await page.getByRole("button", { name: "Refresh report" }).click();
  await expect(page.getByRole("heading", { name: "Owner access required" })).toBeVisible();
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByText(/private upstream detail/)).toHaveCount(0);
});

test("Activation report distinguishes zero, malformed and unavailable data", async ({ page }) => {
  const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  let status = 200;
  let body: unknown = {
    asOf: "2026-11-21T12:00:00.000Z", cohortFrom: "2026-10-21T12:00:00.000Z",
    cohortTo: "2026-11-20T12:00:00.000Z", observationHours: 24, source: "posthog",
    counts: { signups: 0, connected: 0, manual: 0, connectedManual: 0 },
  };
  await page.route("**/api/admin/activation", route => respond(route, body, status));
  await page.goto("/admin/activation");
  await expect(page.getByRole("heading", { name: "No observed eligible signup events" })).toBeVisible();
  await expect(page.getByRole("table").getByText("—", { exact: true })).toHaveCount(3);
  body = { unexpected: "private payload" };
  await page.getByRole("button", { name: "Refresh report" }).click();
  await expect(page.getByRole("heading", { name: "Activation report unavailable" })).toBeVisible();
  for (const nextStatus of [503, 401]) {
    status = nextStatus;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: nextStatus === 401 ? "Sign in again" : "Activation report unavailable" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByText(/private payload/)).toHaveCount(0);
  }
});

test("Log tab opens chooser and Settings Advanced retains Sync in both themes", async ({ page }) => {
  test.setTimeout(60_000);
  const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
  await mockActivationApi(page, state);
  await page.route("**/api/goals/suggested", route => respond(route, null));
  await page.route("**/api/ai-coach/suggestions", route => respond(route, null));
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/");
    const log = page.getByTestId("button-log-activity");
    await expect(log).toHaveAttribute("aria-label", "Log activity");
    await log.click();
    await expect(log).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("pulse-log-sheet")).toBeVisible();
    await page.getByTestId("pulse-log-sheet").evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished.catch(() => {})));
    });
    await page.screenshot({ path: `/tmp/pulse-log-nav-${theme}.png` });
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("pulse-log-sheet")).toBeHidden();
    await expect(log).toBeFocused();
    await expect(log).toHaveAttribute("aria-expanded", "false");
    await page.getByTestId("nav-profile").click();
    await page.getByTestId("button-settings").click();
    const settings = page.getByRole("dialog", { name: "Settings", exact: true });
    const advanced = settings.locator("summary", { hasText: "Advanced" });
    const sync = page.getByTestId("link-sync-connected-sources");
    await expect(sync).toBeHidden();
    await advanced.focus();
    await page.keyboard.press("Enter");
    await expect(sync).toBeVisible();
    await page.screenshot({ path: `/tmp/pulse-advanced-${theme}.png` });
    await sync.click();
    await expect(settings).toBeHidden();
    await expect(page).toHaveURL("/track?tab=devices");
    await expect(page.getByRole("tab", { name: "Fitness Devices" })).toHaveAttribute("aria-selected", "true");
    expect(state.activityPosts).toEqual([]);
  }
});

test("LogSheet opens existing sync and manual routes without creating activity", async ({ page }) => {
  test.setTimeout(60_000);
  const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  for (const [action, tab] of [["sync", "devices"], ["manual", "manual"]]) {
    await page.goto("/pulse-log-sheet-preview.html");
    await page.getByRole("button", { name: "Log activity", exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByText("Start a workout", { exact: true })).toHaveCount(0);
    await page.getByTestId(`pulse-log-sheet-${action}`).click();
    await expect(page).toHaveURL(`/track?tab=${tab}`);
    await expect(page.getByRole("tab", { name: tab === "devices" ? "Fitness Devices" : "Manual Entry", exact: true })).toHaveAttribute("aria-selected", "true", { timeout: 20_000 });
    expect(state.activityPosts).toEqual([]);
  }
});

test("LogSheet supports both themes, keyboard dismissal and narrow screens", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/pulse-log-sheet-preview.html");
  const opener = page.getByRole("button", { name: "Log activity", exact: true });
  for (const theme of ["light", "dark"]) {
    if (theme === "dark") await page.getByRole("button", { name: "Switch to dark theme" }).click();
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Log activity" });
    await expect(dialog).toBeVisible();
    for (let index = 0; index < 5; index++) {
      await page.keyboard.press("Tab");
      await expect.poll(() => dialog.evaluate(el => el.contains(document.activeElement))).toBe(true);
    }
    await page.screenshot({ path: `/tmp/pulse-log-sheet-${theme}.png` });
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await page.getByTestId("pulse-log-sheet-close").click();
    await expect(dialog).toBeHidden();
    await expect(opener).toBeFocused();
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 400 });
  await opener.click();
  await expect(page.getByTestId("pulse-log-sheet")).toHaveCSS("animation-name", "none");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.mouse.click(5, 5);
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("Sync copy keeps technical guidance behind Learn more in both themes", async ({ page }) => {
  const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/track?tab=devices");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const guidance = page.getByTestId("health-sync-guidance");
    await expect(page.getByText("Bring your activity into FayaFlex—sync a supported source or log it manually.")).toBeVisible();
    const caveat = guidance.getByText(/On the mobile app, native health data/);
    await expect(caveat).toBeHidden();
    const summary = guidance.locator("summary");
    await summary.focus();
    await page.keyboard.press("Enter");
    await expect(caveat).toBeVisible();
    await page.keyboard.press("Space");
    await expect(caveat).toBeHidden();
    await page.getByTestId("button-health-log-manually").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.screenshot({ path: `/tmp/pulse-sync-${theme}.png`, fullPage: true });
  }
});

test("Connect Health opens devices but a connection alone cannot complete activation", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "health-user", username: "health-user", firstName: "Health", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await page.getByTestId("button-activation-connect-health").click();

  await expect(page).toHaveURL(/\/track\?tab=devices$/);
  await expect(page.getByTestId("tab-fitness-devices")).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("finish its permission steps");
  await page.getByTestId("button-defer-activation").click();

  state.devices = [{ provider: "health-connect", isConnected: true }];
  await page.goto("/feed");
  await expect(page.getByTestId("button-open-activation")).toHaveText("Resume setup");
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("button-activation-connect-health")).toContainText("Health connected");
  await expect(page.getByTestId("activation-checklist")).toContainText("positive activity is still needed");
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("button-defer-activation").click();

  state.hasMeaningfulActivity = true;
  await page.reload();
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "connect_health", definition: "positive_activity_v2" } },
  ]);
});

test("team creation preserves activation until meaningful activity, then offers the existing invite flow", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "team-user", username: "team-user", firstName: "Team", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await page.getByTestId("button-activation-join-team").click();

  await expect(page).toHaveURL(/\/team-selection$/);
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("join a team with an invite code");
  await page.getByTestId("button-defer-activation").click();
  await page.getByTestId("tab-create-team").click();
  await page.getByTestId("input-team-name").fill("Activation Test Team");
  await page.getByTestId("button-create-team").click();

  await expect.poll(() => state.teamPosts).toHaveLength(1);
  expect(state.teamPosts).toEqual([{ name: "Activation Test Team" }]);
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/feed");
  await expect(page.getByTestId("button-open-activation")).toHaveText("Resume setup");
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("button-activation-join-team")).toContainText("Team joined");
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("button-defer-activation").click();

  state.hasMeaningfulActivity = true;
  await page.reload();
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("button-activation-team-participation")).toContainText("Invite a teammate");
  await page.getByTestId("button-activation-team-participation").click();
  await expect(page).toHaveURL(/\/teams$/);
  expect(state.teamPosts).toEqual([{ name: "Activation Test Team" }]);
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "join_team", definition: "positive_activity_v2" } },
  ]);
});

test("skipping the tour preserves the first-name gate and a failed profile save can be retried", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "retry-profile", username: "retry-profile", firstName: null, townId: null },
    profileFailures: 1,
  });
  await mockActivationApi(page, state);
  await page.goto("/");
  await page.getByTestId("button-skip-onboarding").click();
  await expect(page.getByTestId("button-skip-city-gate")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeVisible();
  await page.getByTestId("input-gate-firstname").fill("Alex");
  await expect(page.getByTestId("input-gate-firstname")).toHaveValue("Alex");
  await page.getByTestId("button-skip-city-gate").click();
  await expect(page.getByTestId("error-profile-gate")).toBeVisible();
  await expect(page.getByTestId("input-gate-firstname")).toHaveValue("Alex");
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("fayaflex_profile_gate_complete_retry-profile"))).toBeNull();
  await page.getByTestId("button-skip-city-gate").click();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  expect(state.profilePatches).toEqual([{ firstName: "Alex" }, { firstName: "Alex" }]);
});

test("a successful HTTP profile response without the required name does not release the gate", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "invalid-profile", username: "invalid-profile", firstName: null, townId: null },
    profileResponseMissingName: true,
  });
  await mockActivationApi(page, state);
  await page.goto("/");
  await page.getByTestId("button-skip-onboarding").click();
  await page.getByTestId("input-gate-firstname").fill("Alex");
  await expect(page.getByTestId("input-gate-firstname")).toHaveValue("Alex");
  await page.getByTestId("button-skip-city-gate").click();
  await expect(page.getByTestId("error-profile-gate")).toBeVisible();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeVisible();
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
});

test("failed progress queries remain recoverable and never falsely complete activation", async ({ page }) => {
  const state = emptyActivationState({ queryFailures: ["activation/progress"] });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/feed");
  await expect(page.getByTestId("activation-status-unavailable")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("button-retry-activation-status").click();
  await expect(page.getByTestId("activation-status-unavailable")).toBeVisible();
  state.queryFailures = [];
  await page.getByTestId("button-retry-activation-status").click();
  await expect(page.getByTestId("activation-status-unavailable")).toBeHidden();
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("the checklist treats a malformed progress response as unavailable, not complete", async ({ page }) => {
  const state = emptyActivationState();
  await mockActivationApi(page, state);
  await page.route("**/api/activation/progress", (route) => respond(route, {
    hasMeaningfulActivity: "true", healthConnected: true, teamJoined: true, activeTeammates: 0,
  }));
  await bypassTutorialAndProfile(page, String(state.user.id));
  // The dedicated endpoint, not Home's raw activity list, owns this contract.
  await page.goto("/privacy");
  await expect(page.getByTestId("activation-status-unavailable")).toBeVisible();
  await expect(page.getByTestId("button-activation-log-activity")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("a failed activity save retains the resume prompt and completes only after a successful retry", async ({ page }) => {
  const state = emptyActivationState({ activityFailures: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/feed");
  await page.getByTestId("button-activation-log-activity").click();
  await page.getByTestId("input-calories").fill("123");
  await page.getByTestId("button-submit-entry").click();
  await expect.poll(() => state.activityPosts.length).toBe(1);
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("save positive activity dated on or after signup");
  await page.getByTestId("button-defer-activation").click();
  await page.reload();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("save positive activity dated on or after signup");
  await page.getByTestId("button-defer-activation").click();
  await page.getByTestId("input-calories").fill("123");
  await page.getByTestId("button-submit-entry").click();
  await expect.poll(() => state.activityPosts.length).toBe(2);
  await expect.poll(() => state.hasMeaningfulActivity).toBe(true);
  // The mocked API receiving a write is earlier than the UI's confirmed
  // success callback. Do not reload the page before that callback runs.
  await expect.poll(() => journeyEvents(page, "activity_logged")).toHaveLength(1);
  await page.goto("/feed");
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "log_activity", definition: "positive_activity_v2" } },
  ]);
});

test("already active sessions do not emit a new checklist exposure or conversion", async ({ page }) => {
  const state = emptyActivationState({
    activities: [{ id: "existing-activity", calories: 400 }],
    hasMeaningfulActivity: true,
    activeTeammates: 1,
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/");
  await expect(page.getByTestId("button-log-activity")).toBeVisible();
  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  expect(await journeyEvents(page, "activation_checklist_viewed")).toEqual([]);
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("historical and zero activity rows do not override negative server progress", async ({ page }) => {
  const state = emptyActivationState({
    devices: [{ provider: "health-connect", isConnected: true }],
    teams: [{ id: "existing-team", name: "Morning Movers", memberCount: 1 }],
    activities: [
      { id: "zero-entry", calories: 0, steps: 0, date: "2026-03-02" },
      { id: "pre-signup-entry", calories: 310, date: "2001-01-01" },
    ],
    hasMeaningfulActivity: false,
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/privacy");
  await expect(page.getByTestId("button-activation-connect-health")).toContainText("Health connected");
  await expect(page.getByTestId("button-activation-join-team")).toContainText("Team joined");
  await expect(page.getByTestId("button-activation-log-activity")).toBeVisible();
  await expect(page.getByTestId("button-activation-team-participation")).toBeHidden();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  expect(state.progressRequests).toBeGreaterThan(0);
});

test("a successful activity POST is not completion until the progress API confirms meaningful evidence", async ({ page }) => {
  const state = emptyActivationState({ activityQualifiesForProgress: false });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/feed");
  await page.getByTestId("button-activation-log-activity").click();
  await page.getByTestId("input-calories").fill("218");
  await page.getByTestId("button-submit-entry").click();
  await expect.poll(() => state.activities.length).toBe(1);
  await page.goto("/feed");
  await expect(page.getByTestId("button-open-activation")).toHaveText("Resume setup");
  expect(state.hasMeaningfulActivity).toBe(false);
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);

  state.hasMeaningfulActivity = true;
  await page.reload();
  await expect(page.getByTestId("button-open-activation")).toHaveText("Move together");
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "log_activity", definition: "positive_activity_v2" } },
  ]);
});

test("a failed progress refetch never presents previously verified health or team progress as current", async ({ page }) => {
  const state = emptyActivationState({
    hasMeaningfulActivity: true,
    activeTeammates: 1,
    devices: [{ provider: "health-connect", isConnected: true }],
    teams: [{ id: "existing-team", name: "Morning Movers", memberCount: 2 }],
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/privacy");
  await expect.poll(() => state.progressRequests).toBeGreaterThan(0);
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  state.queryFailures = ["activation/progress"];
  // Same React tree and query key: this exercises a failed refetch with
  // earlier successful query data still in the cache, not just a cold failure.
  await page.getByRole("link", { name: /home/i }).first().click();
  await expect(page).toHaveURL(/\/$/);
  // Client-side navigation retains that cache and the mounted legacy hooks,
  // but exposes their presentation on Feed rather than Pulse's Home.
  await page.evaluate(() => window.history.pushState(null, "", "/feed"));
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByTestId("activation-status-unavailable")).toBeVisible();
  await expect(page.getByTestId("button-activation-connect-health")).toContainText("Connect Health");
  await expect(page.getByTestId("button-activation-join-team")).toContainText("Join a Team");
  await expect(page.getByTestId("button-activation-team-participation")).toBeHidden();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

for (const status of [401, 403]) {
  test(`growth review handles ${status} without revealing server response details`, async ({ page }) => {
    const state = emptyActivationState({ hasMeaningfulActivity: true, activeTeammates: 1 });
    await mockActivationApi(page, state);
    await bypassTutorialAndProfile(page, String(state.user.id));
    let overviewRequests = 0;
    await page.route("**/api/growth/overview", async route => {
      overviewRequests += 1;
      await respond(route, { message: "private-member@example.test", overview: { accounts: 987654 } }, status);
    });
    await page.goto("/growth-review");
    await expect(page.getByRole("heading", { name: status === 403 ? "Owner access required" : "Sign in again" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("private-member@example.test");
    await expect(page.locator("body")).not.toContainText("987654");
    await expect(page.getByRole("heading", { name: "The next 90 days" })).toBeHidden();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => overviewRequests).toBe(2);
    await expect(page.getByRole("heading", { name: status === 403 ? "Owner access required" : "Sign in again" })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
}

test("growth review renders owner API counts and manual plan links, then hides cached data after a forbidden refresh", async ({ page }) => {
  const state = emptyActivationState({
    hasMeaningfulActivity: true, activeTeammates: 1,
    user: { id: "growth-owner", username: "growth-owner", firstName: "Alex", townId: "test-town", isPlatformOwner: true },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  let forbidden = false;
  let overviewRequests = 0;
  await page.route("**/api/growth/overview", async route => {
    overviewRequests += 1;
    if (forbidden) {
      await respond(route, { message: "private-owner-denial" }, 403);
      return;
    }
    await respond(route, {
      asOf: "2026-03-02T08:30:00Z",
      timezone: "Africa/Johannesburg",
      overview: {
        accounts: 137, withActivity: 83, connected: 61, active7: 29,
        active30: 47, prior30: 39, returning30: 23, firstValue24h: 31,
        eligible24h: 129, teams: 19, soloTeams: 7, posts30: 36, likes30: 58, comments30: 17,
      },
      weekly: [{ week: "2026-02-23", members: 11 }],
      teamHealth: [{ teamId: "morning-movers", name: "Morning Movers", members: 6, activeMembers: 4 }],
      deliveries: [{ status: "sent", count: 43 }, { status: "uncertain", count: 2 }],
      limitations: ["Test fixture: small samples need manual review."],
    });
  });
  await page.goto("/growth-review");
  await expect(page.getByRole("heading", { name: "Community overview" })).toBeVisible();
  const overview = page.getByRole("table").filter({ has: page.locator("caption", { hasText: "Members, recorded activity and community actions" }) });
  for (const [label, value] of [
    ["Member accounts", "137"],
    ["Members with recorded activity", "83"],
    ["Recorded activity · last 7 days", "29"],
    ["Recorded activity · last 30 days", "47"],
    ["Recorded activity · previous 30 days", "39"],
    ["Recorded activity · both 30-day periods", "23"],
    ["First positive evidence within 24 hours", "31"],
    ["Accounts eligible for 24-hour observation", "129"],
  ]) {
    await expect(overview.getByRole("row").filter({ has: page.getByRole("cell", { name: label, exact: true }) }).getByRole("cell").last()).toHaveText(value);
  }
  await expect(page.getByRole("row").filter({ hasText: "2026-02-23" })).toContainText("11");
  const team = page.getByRole("row").filter({ hasText: "Morning Movers" });
  await expect(team.getByRole("cell")).toHaveText(["Morning Movers", "6", "4"]);
  await expect(team.getByRole("link")).toHaveAttribute("href", "/teams/morning-movers");
  await expect(page.getByRole("row").filter({ has: page.getByRole("cell", { name: "uncertain", exact: true }) }).getByRole("cell").last()).toHaveText("2");
  await expect(page.getByText("Test fixture: small samples need manual review.")).toBeVisible();
  await expect(page.getByText(/not app opens/).first()).toBeVisible();
  await expect(page.getByText(/does not save checklist progress/)).toBeVisible();
  for (const day of ["30", "60", "90"]) {
    await expect(page.getByRole("list", { name: `Day ${day} manual checklist` })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Review device setup" })).toHaveAttribute("href", "/track?tab=devices");
  await expect(page.getByRole("link", { name: "Open teams and invites" })).toHaveAttribute("href", "/teams");
  await expect(page.getByRole("link", { name: "Plan the next challenge" })).toHaveAttribute("href", "/global-challenges");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  forbidden = true;
  await page.getByRole("button", { name: "Refresh overview" }).click();
  await expect(page.getByRole("heading", { name: "Owner access required" })).toBeVisible();
  expect(overviewRequests).toBe(2);
  await expect(page.getByRole("table")).toHaveCount(0);
  await expect(page.getByText("Morning Movers", { exact: true })).toBeHidden();
  await expect(page.locator("body")).not.toContainText("private-owner-denial");
});

test("password login measures one failed attempt and one completed retry without private dimensions", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false, loginFailures: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/auth");
  await page.getByTestId("button-login").click();
  expect(await journeyEvents(page, "auth_started")).toEqual([]);
  await page.getByTestId("input-login-username").fill("private@example.test");
  await page.getByTestId("input-login-password").fill("private-password");
  await page.getByTestId("button-login").click();
  await expect(page.getByTestId("error-login-banner")).toBeVisible();
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
  await page.getByTestId("button-login").click();
  await expect(page).toHaveURL(/\/$/);
  const events = (await journeyEvents(page)).filter((event) => event.name.startsWith("auth_"));
  expect(events).toEqual([
    { name: "auth_started", data: { method: "password", intent: "login" } },
    { name: "auth_failed", data: { method: "password", intent: "login" } },
    { name: "auth_started", data: { method: "password", intent: "login" } },
    { name: "auth_completed", data: { method: "password", intent: "login" } },
  ]);
  expect(state.loginPosts).toEqual([
    { username: "private@example.test", password: "private-password" },
    { username: "private@example.test", password: "private-password" },
  ]);
  await page.reload();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/feed");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  expect(await journeyEvents(page, "auth_completed")).toHaveLength(1);
});

test("password signup records signup intent only after valid submission", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false, registerFailures: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/auth");
  await page.getByTestId("button-switch-to-signup").click();
  await page.getByTestId("button-register").click();
  expect(await journeyEvents(page, "auth_started")).toEqual([]);
  await page.getByTestId("input-register-username").fill("new-private-user");
  await page.getByTestId("input-register-password").fill("private-password");
  await page.getByTestId("input-email").fill("private@example.test");
  await page.getByTestId("button-register").click();
  await expect(page.getByTestId("error-register-banner")).toBeVisible();
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
  await page.getByTestId("button-register").click();
  await expect(page).toHaveURL(/\/$/);
  const signupPayload = {
    username: "new-private-user", password: "private-password", email: "private@example.test",
  };
  expect(state.registerPosts).toEqual([signupPayload, signupPayload]);
  expect(await journeyEvents(page, "auth_started")).toEqual([
    { name: "auth_started", data: { method: "password", intent: "signup" } },
    { name: "auth_started", data: { method: "password", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_failed")).toEqual([
    { name: "auth_failed", data: { method: "password", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([
    { name: "auth_completed", data: { method: "password", intent: "signup" } },
  ]);
});

test("cancelled passkey ceremony is not an auth failure or completion", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, "get", {
      value: async () => { throw new DOMException("Private cancellation detail", "AbortError"); },
    });
  });
  await page.goto("/auth");
  await page.getByTestId("input-login-username").fill("private@example.test");
  await page.getByTestId("button-passkey-login").click();
  await expect(page.getByTestId("error-login-banner")).toContainText("Passkey sign-in was cancelled");
  expect(await journeyEvents(page, "auth_started")).toEqual([
    { name: "auth_started", data: { method: "passkey", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([
    { name: "auth_cancelled", data: { method: "passkey", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_failed")).toEqual([]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
});

test("successful passkey verification records completion once and does not expose credentials", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.addInitScript(() => {
    Object.defineProperty(navigator.credentials, "get", {
      value: async () => ({
        id: "private-passkey-id",
        rawId: new Uint8Array([1]).buffer,
        type: "public-key",
        response: {
          authenticatorData: new Uint8Array([2]).buffer,
          clientDataJSON: new Uint8Array([3]).buffer,
          signature: new Uint8Array([4]).buffer,
        },
        getClientExtensionResults: () => ({}),
      }),
    });
  });
  await page.goto("/auth");
  await page.getByTestId("input-login-username").fill("private@example.test");
  await page.getByTestId("button-passkey-login").click();
  await expect(page).toHaveURL(/\/$/);
  expect(state.passkeyVerifyPosts).toHaveLength(1);
  expect(await journeyEvents(page, "auth_started")).toEqual([
    { name: "auth_started", data: { method: "passkey", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([
    { name: "auth_completed", data: { method: "passkey", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_failed")).toEqual([]);
});

test("a passkey service error is failed, not cancelled, and password sign-in stays available", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await page.route("**/api/passkey/login/start", (route) => respond(route, { message: "Private server failure" }, 500));
  await page.goto("/auth");
  await page.getByTestId("input-login-username").fill("private@example.test");
  await page.getByTestId("button-passkey-login").click();
  await expect(page.getByTestId("error-login-banner")).toBeVisible();
  await expect(page.getByTestId("button-login")).toBeEnabled();
  expect(await journeyEvents(page, "auth_failed")).toEqual([
    { name: "auth_failed", data: { method: "passkey", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
});

test("Google signup intent can complete an existing account without duplicate callback outcomes", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await mockSocialSdks(page);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/auth");
  await expect(page.getByTestId("button-login")).toBeVisible();
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-switch-to-signup").click();
  await expect(page.getByTestId("social-auth-buttons")).toContainText("sign in to an existing one");
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => {
    void window.__googleCredential({ credential: "private-google-credential" });
    void window.__googleCredential({ credential: "private-google-credential" });
  });
  await expect(page).toHaveURL(/\/$/);
  expect(state.socialPosts).toEqual([{
    path: "/api/auth/google", payload: { idToken: "private-google-credential" },
  }]);
  expect(await journeyEvents(page, "auth_started")).toEqual([
    { name: "auth_started", data: { method: "google", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([
    { name: "auth_completed", data: { method: "google", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([]);
  expect(await journeyEvents(page, "auth_failed")).toEqual([]);
});

test("Google popup retry after dismissal is distinct from missing credentials", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await mockSocialSdks(page);
  await page.goto("/auth");
  await expect(page.getByTestId("button-login")).toBeVisible();
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-google-signin").click();
  // Closing the Google popup sends no callback. A second click must work.
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => window.__googleCredential({}));
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([
    { name: "auth_cancelled", data: { method: "google", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_failed")).toEqual([
    { name: "auth_failed", data: { method: "google", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_started")).toHaveLength(2);
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
  expect(state.socialPosts).toEqual([]);
});

test("Google backend failure does not complete or become a cancellation", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false, socialFailures: 1 });
  await mockActivationApi(page, state);
  await mockSocialSdks(page);
  await page.goto("/auth");
  await expect(page.getByTestId("button-login")).toBeVisible();
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => window.__googleCredential({ credential: "private-google-credential" }));
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  expect(await journeyEvents(page, "auth_failed")).toEqual([
    { name: "auth_failed", data: { method: "google", intent: "login" } },
  ]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([]);
});

test("Apple popup cancellation, backend failure, and existing-account completion stay separate", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false, socialFailures: 1 });
  await mockActivationApi(page, state);
  await mockSocialSdks(page);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/auth");
  await expect(page.getByTestId("button-login")).toBeVisible();
  test.skip(await page.getByTestId("social-auth-buttons").count() === 0, "Social providers are not configured");
  await page.getByTestId("button-apple-signin").click();
  await expect(page.getByTestId("button-apple-signin")).toBeEnabled();
  expect(state.socialPosts).toEqual([]);
  expect(await journeyEvents(page, "auth_cancelled")).toEqual([
    { name: "auth_cancelled", data: { method: "apple", intent: "login" } },
  ]);
  await page.getByTestId("button-switch-to-signup").click();
  await page.evaluate(() => { window.__appleOutcome = "complete"; });
  await page.getByTestId("button-apple-signin").click();
  await expect(page.getByTestId("button-apple-signin")).toBeEnabled();
  expect(await journeyEvents(page, "auth_failed")).toEqual([
    { name: "auth_failed", data: { method: "apple", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_completed")).toEqual([]);
  await page.getByTestId("button-apple-signin").click();
  await expect(page).toHaveURL(/\/$/);
  expect(state.socialPosts).toHaveLength(2);
  expect(await journeyEvents(page, "auth_completed")).toEqual([
    { name: "auth_completed", data: { method: "apple", intent: "signup" } },
  ]);
  expect(await journeyEvents(page, "auth_started")).toHaveLength(3);
});
test('Home offers either path without reopening setup over the tracking form', async ({page}) => {
  const state = emptyActivationState();
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.setViewportSize({width: 360, height: 640});
  await page.goto('/');
  await expect(page.getByTestId('pulse-setup-workout')).toContainText('Log manually');
  await page.getByTestId('pulse-setup-health').click();
  await expect(page.getByTestId('button-health-log-manually')).toBeVisible();
  await expect(page.getByTestId('button-open-activation')).toBeVisible();
  await page.getByTestId('button-open-activation').click();
  await page.getByTestId('button-activation-log-activity').click();
  await expect(page.getByTestId('tab-manual-entry')).toHaveAttribute('data-state','active');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByTestId('input-steps').fill('125');
  await page.getByTestId('button-submit-entry').click();
  await expect(page.getByTestId('button-open-activation')).toHaveText('Move together');
  await expect.poll(() => journeyEvents(page,'activation_completed')).toEqual([
    {name:'activation_completed', data:{action:'log_activity',definition:'positive_activity_v2'}},
  ]);
});
