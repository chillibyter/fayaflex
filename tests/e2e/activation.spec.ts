import { expect, test, type Page, type Route } from "playwright/test";

type JourneyEvent = { name: string; data?: Record<string, string | number | boolean> };

declare global {
  interface Window {
    __journeyEvents: JourneyEvent[];
    __googleCredential: (response: { credential?: string }) => Promise<void>;
    __googlePrompt: (notification: unknown) => void;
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
  queryFailures: Array<"devices" | "activities" | "teams">;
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
            prompt(callback: Window["__googlePrompt"]) {
              window.__googlePrompt = callback;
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
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await expect.poll(() => journeyEvents(page, "activation_checklist_viewed")).toEqual([
    { name: "activation_checklist_viewed", data: { presentation: "expanded" } },
  ]);

  await page.reload();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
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

  await page.goto("/");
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

test("logging a manual activity dismisses activation only after the activity API changes", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "manual-user", username: "manual-user", firstName: "Manual", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/");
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
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "log_activity" } },
  ]);
  await page.reload();
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  expect(await journeyEvents(page, "activation_completed")).toHaveLength(1);
});

test("a connected-health API result dismisses activation and Connect Health opens devices", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "health-user", username: "health-user", firstName: "Health", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/");
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
  await page.getByTestId("button-activation-connect-health").click();

  await expect(page).toHaveURL(/\/track\?tab=devices$/);
  await expect(page.getByTestId("tab-fitness-devices")).toHaveAttribute("data-state", "active");
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("finish its permission steps");
  await page.getByTestId("button-defer-activation").click();

  state.devices = [{ provider: "health-connect", isConnected: true }];
  await page.goto("/");
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "connect_health" } },
  ]);
});

test("team membership dismisses activation only after the team API changes", async ({ page }) => {
  const state = emptyActivationState({
    user: { id: "team-user", username: "team-user", firstName: "Team", townId: "test-town" },
  });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));

  await page.goto("/");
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
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "join_team" } },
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
  const state = emptyActivationState({ queryFailures: ["devices", "activities", "teams"] });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/");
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
  await page.route("**/api/activities", (route) => respond(route, { message: "Unexpected progress response" }));
  await bypassTutorialAndProfile(page, String(state.user.id));
  // Use a static route to isolate the checklist from Home's independent
  // activity rendering contract. This is not an end-to-end contract test.
  await page.goto("/privacy");
  await expect(page.getByTestId("activation-status-unavailable")).toBeVisible();
  await expect(page.getByTestId("button-activation-log-activity")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
});

test("a failed activity save retains the resume prompt and completes only after a successful retry", async ({ page }) => {
  const state = emptyActivationState({ activityFailures: 1 });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/");
  await page.getByTestId("button-activation-log-activity").click();
  await page.getByTestId("input-calories").fill("123");
  await page.getByTestId("button-submit-entry").click();
  await expect.poll(() => state.activityPosts.length).toBe(1);
  await expect(page.getByTestId("button-open-activation")).toBeVisible();
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("then save the entry");
  await page.getByTestId("button-defer-activation").click();
  await page.reload();
  await page.getByTestId("button-open-activation").click();
  await expect(page.getByTestId("text-activation-next-step")).toContainText("then save the entry");
  await page.getByTestId("button-defer-activation").click();
  await page.getByTestId("input-calories").fill("123");
  await page.getByTestId("button-submit-entry").click();
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  await expect.poll(() => journeyEvents(page, "activation_completed")).toEqual([
    { name: "activation_completed", data: { action: "log_activity" } },
  ]);
});

test("already active sessions do not emit a new checklist exposure or conversion", async ({ page }) => {
  const state = emptyActivationState({ activities: [{ id: "existing-activity", calories: 400 }] });
  await mockActivationApi(page, state);
  await bypassTutorialAndProfile(page, String(state.user.id));
  await page.goto("/");
  await expect(page.getByTestId("button-log-activity")).toBeVisible();
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
  expect(await journeyEvents(page, "activation_checklist_viewed")).toEqual([]);
  expect(await journeyEvents(page, "activation_completed")).toEqual([]);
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
  // If this deployment does not configure Google, the production component
  // intentionally hides its social block. Report that boundary as skipped.
  await expect(page.getByTestId("button-login")).toBeVisible();
  test.skip(await page.getByTestId("social-auth-buttons").count() === 0, "Google client ID is not configured");
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-switch-to-signup").click();
  await expect(page.getByTestId("social-auth-buttons")).toContainText("sign in to an existing one");
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => {
    window.__googlePrompt({
      isDismissedMoment: () => true,
      getDismissedReason: () => "credential_returned",
    });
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

test("Google user dismissal is distinct from unavailable-provider failure", async ({ page }) => {
  const state = emptyActivationState({ authenticated: false });
  await mockActivationApi(page, state);
  await mockSocialSdks(page);
  await page.goto("/auth");
  await expect(page.getByTestId("button-login")).toBeVisible();
  test.skip(await page.getByTestId("social-auth-buttons").count() === 0, "Google client ID is not configured");
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => {
    const dismissal = { isSkippedMoment: () => true, getSkippedReason: () => "user_cancel" };
    window.__googlePrompt(dismissal);
    window.__googlePrompt(dismissal);
  });
  await expect(page.getByTestId("button-google-signin")).toBeEnabled();
  await page.getByTestId("button-google-signin").click();
  await page.evaluate(() => window.__googlePrompt({ isNotDisplayed: () => true }));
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
  test.skip(await page.getByTestId("social-auth-buttons").count() === 0, "Google client ID is not configured");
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