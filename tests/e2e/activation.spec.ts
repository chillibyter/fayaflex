import { expect, test, type Page, type Route } from "playwright/test";

type ActivationState = {
  user: Record<string, unknown>;
  devices: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  teams: Array<Record<string, unknown>>;
  profilePatches: Array<Record<string, unknown>>;
  activityPosts: Array<Record<string, unknown>>;
  teamPosts: Array<Record<string, unknown>>;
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

    if (path === "/api/auth/user") {
      if (method === "PATCH") {
        const payload = JSON.parse(request.postData() || "{}");
        state.profilePatches.push(payload);
        state.user = { ...state.user, ...payload };
      }
      await respond(route, state.user);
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

  for (let step = 0; step < 4; step += 1) {
    await page.getByTestId("button-onboarding-next").click();
  }
  await expect(page.getByTestId("text-slide-title-getstarted")).toBeVisible();
  await page.getByTestId("button-onboarding-next").click();

  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeVisible();
  await page.getByTestId("input-gate-firstname").fill("Alex");
  await page.getByTestId("button-skip-city-gate").click();

  expect(state.profilePatches).toEqual([{ firstName: "Alex" }]);
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
  await expect(page.getByTestId("activation-checklist")).toBeVisible();

  await page.reload();
  await expect(page.getByTestId("dialog-profile-completion-gate")).toBeHidden();
  await expect(page.getByTestId("activation-checklist")).toBeVisible();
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

  state.devices = [{ provider: "health-connect", isConnected: true }];
  await page.goto("/");
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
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
  await page.getByTestId("tab-create-team").click();
  await page.getByTestId("input-team-name").fill("Activation Test Team");
  await page.getByTestId("button-create-team").click();

  await expect.poll(() => state.teamPosts).toHaveLength(1);
  expect(state.teamPosts).toEqual([{ name: "Activation Test Team" }]);
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByTestId("activation-checklist")).toBeHidden();
});