import { expect, test, type Page, type Route } from "playwright/test";

const userId = "journey-challenge-member";
const challengeId = "journey-challenge";
type Entry = { userId: string; teamId: string | null };
type Event = { name: string; data: Record<string, string> };
type State = ReturnType<typeof createState>;

function createState() {
  return {
    challenge: {
      id: challengeId, title: "Journey challenge", description: "A community activity challenge.",
      startDate: "2099-10-01", endDate: "2099-10-14", registrationCutoffDate: null as string | null,
      timezone: "Africa/Johannesburg", teamPrizeCents: 10000, individualPrizeCents: 10000,
      status: "published", phase: "upcoming", createdBy: "journey-owner",
      createdAt: "2026-01-01T12:00:00.000Z", finalizedAt: null,
    },
    owner: false,
    createFailures: 0,
    creations: 0,
    includeDraft: false,
    ownerReads: 0,
    entry: null as Entry | null,
    teams: [{ id: "journey-team", name: "Journey team" }],
    posts: [] as Array<{ teamId: string | null }>,
    withdrawals: 0,
    entryFailures: 0,
    withdrawalFailures: 0,
    detailFailures: 0,
    listFailures: 0,
    teamFailures: 0,
    entryGate: undefined as Promise<void> | undefined,
    teamsGate: undefined as Promise<void> | undefined,
    detailReads: 0,
  };
}

function detail(state: State) {
  return {
    challenge: state.challenge, entry: state.entry, entriesCount: state.entry ? 1 : 0,
    individuals: [], teams: [], rules: ["Only activity within the challenge dates counts."],
  };
}

async function json(route: Route, body: unknown, status = 200) {
  await route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

async function installJourney(page: Page, state: State) {
  await page.addInitScript((id) => {
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    localStorage.setItem(`fayaflex_activation_deferred_${id}`, "true");
    const events: Array<{ name: string; data: Record<string, string> }> = [];
    Object.assign(window, { journeyEvents: events, umami: { track: (name: string, data: Record<string, string>) => { events.push({ name, data }); } } });
  }, userId);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === "/api/auth/user") return json(route, { id: userId, username: "Journey member", firstName: "Journey", townId: "journey-town" });
    if (path === "/api/activities") return json(route, [{ id: "existing-activity", date: "2026-01-01", calories: 100 }]);
    if (path === "/api/global-challenges") {
      if (request.method() === "POST") {
        state.creations++;
        if (state.createFailures-- > 0) return json(route, { message: "Could not save" }, 503);
        return json(route, { challenge: state.challenge }, 201);
      }
      if (state.listFailures-- > 0) return json(route, { message: "Private account error must not reach analytics" }, 503);
      return json(route, { challenges: [state.challenge, ...(state.includeDraft ? [{ ...state.challenge, id: "private-draft", title: "Private owner draft", status: "draft", phase: "draft" }] : [])], canManage: state.owner, currentUserId: userId });
    }
    if (path === `/api/global-challenges/${state.challenge.id}/enter`) {
      if (request.method() === "DELETE") {
        state.withdrawals++;
        if (state.withdrawalFailures-- > 0) return json(route, { message: "Private withdrawal failure" }, 503);
        state.entry = null;
      } else {
        const payload = request.postDataJSON();
        state.posts.push(payload);
        await state.entryGate;
        if (state.entryFailures-- > 0) return json(route, { message: "Private entry failure" }, 503);
        state.entry = { userId, teamId: payload.teamId };
      }
      return json(route, detail(state));
    }
    if (path === `/api/global-challenges/${state.challenge.id}`) {
      state.detailReads++;
      if (state.detailFailures-- > 0) return json(route, { message: "Private detail failure" }, 503);
      return json(route, detail(state));
    }
    if (path === "/api/teams") {
      await state.teamsGate;
      if (state.teamFailures-- > 0) return json(route, { message: "Private team failure" }, 503);
      return json(route, state.teams);
    }
    if (path.startsWith("/api/email-campaigns/") || path.startsWith("/api/push-campaigns/")) {
      state.ownerReads++;
      return json(route, { message: "Campaign status unavailable in this test" }, 503);
    }
    return json(route, []);
  });
}

async function journeyEvents(page: Page): Promise<Event[]> {
  return page.evaluate(() => (window as unknown as { journeyEvents: Event[] }).journeyEvents.filter(event => event.name.startsWith("global_challenge")));
}

function assertSafeEvents(events: Event[]) {
  const allowed: Record<string, string[]> = {
    location: ["challenge_list", "challenge_detail"], role: ["owner", "participant"],
    source: ["direct", "direct_join", "direct_standings", "list", "home"],
    destination: ["join", "detail", "standings"], method: ["category", "shortcut", "anchor"], board: ["live", "final"],
    content: ["available", "empty"], entry_status: ["entered", "not_entered"],
    registration: ["open", "closed"], entry_type: ["team", "individual"],
    reason: ["eligibility", "authentication", "permission", "unavailable", "registration_closed", "request_failed"],
  };
  for (const event of events) {
    for (const [key, value] of Object.entries(event.data)) {
      expect(typeof value).toBe("string");
      expect(allowed[key], `Unexpected analytics dimension ${key}`).toBeDefined();
      expect(allowed[key]).toContain(value);
    }
  }
  expect(JSON.stringify(events)).not.toContain(userId);
  expect(JSON.stringify(events)).not.toContain(challengeId);
  expect(JSON.stringify(events)).not.toContain("Journey team");
  expect(JSON.stringify(events)).not.toContain("Private");
}

test("list to individual entry has one measured start/success, no duplicates, and a next action", async ({ page }) => {
  const state = createState();
  let releaseEntry!: () => void;
  state.entryGate = new Promise(resolve => { releaseEntry = resolve; });
  await installJourney(page, state);
  await page.goto("/global-challenges");
  await expect(page.getByText("Registration open · View details and enter")).toBeVisible();
  await page.getByRole("link").filter({ hasText: "Journey challenge" }).click();
  const journey = page.getByTestId("challenge-entry-journey");
  const enter = journey.getByRole("button", { name: "Enter challenge", exact: true });
  await expect(enter).toBeEnabled();
  // Two clicks in the same browser turn also exercise the synchronous lock.
  await enter.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  await expect.poll(() => state.posts.length).toBe(1);
  await expect(journey.getByRole("button", { name: "Entering…" })).toBeDisabled();
  await expect(journey.getByText("Submitting your entry… Please wait for confirmation.")).toBeVisible();
  expect((await journeyEvents(page)).filter(event => event.name.endsWith("_succeeded"))).toHaveLength(0);
  releaseEntry();
  await expect(journey.getByText("You're entered as an individual.", { exact: false })).toBeVisible();
  await expect(journey.getByRole("link", { name: "Log an activity" })).toHaveAttribute("href", "/track?tab=manual");
  await expect(journey.getByRole("link", { name: "Connect a health device" })).toHaveAttribute("href", "/track?tab=devices");
  await expect(journey.getByRole("button", { name: "Enter challenge", exact: true })).toHaveCount(0);
  await expect.poll(() => state.detailReads).toBeGreaterThan(1);
  expect(state.posts).toEqual([{ teamId: null }]);
  const events = await journeyEvents(page);
  expect(events.map(event => event.name)).toEqual([
    "global_challenge_viewed", "global_challenge_viewed",
    "global_challenge_entry_started", "global_challenge_entry_succeeded",
  ]);
  expect(events[0].data.location).toBe("challenge_list");
  expect(events[1].data.location).toBe("challenge_detail");
  expect(events[2].data.source).toBe("list");
  assertSafeEvents(events);
});

test("creation telemetry measures a saved challenge once, not failed saves or reloads", async ({ page }) => {
  const state = createState();
  state.owner = true;
  state.createFailures = 1;
  await installJourney(page, state);
  await page.goto("/global-challenges");
  await page.getByRole("button", { name: "Create", exact: true }).click();
  await page.getByLabel("Title", { exact: true }).fill("Private test challenge");
  await page.getByLabel("Starts (SAST)").fill("2099-10-01");
  await page.getByLabel("Ends inclusive (SAST)").fill("2099-10-14");
  const save = page.getByRole("button", { name: "Save challenge", exact: true });
  await save.click();
  await expect(page.getByText("Could not save challenge", { exact: true })).toBeVisible();
  const creations = () => page.evaluate(() => (window as unknown as { journeyEvents: Event[] }).journeyEvents
    .filter(event => event.name === "challenge_created"));
  expect(await creations()).toEqual([]);
  await save.click();
  await expect.poll(creations).toEqual([{ name: "challenge_created", data: { location: "challenge", role: "owner" } }]);
  expect(state.creations).toBe(2);
  await expect(page).toHaveURL(new RegExp(`/global-challenges/${challengeId}$`));
  await page.reload();
  await expect(page.getByText("Journey challenge", { exact: true })).toBeVisible();
  expect(await creations()).toEqual([]);
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await page.screenshot({ path: `/tmp/event-challenge-${theme}.png` });
  }
});

test("entry failure stays unentered, offers refresh and retry, and succeeds only after a new response", async ({ page }) => {
  const state = createState();
  state.entryFailures = 1;
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await journey.getByRole("button", { name: "Enter challenge", exact: true }).click();
  await expect(journey.getByRole("alert")).toContainText("We couldn't confirm your change.");
  expect(state.entry).toBeNull();
  expect((await journeyEvents(page)).map(event => event.name)).toEqual([
    "global_challenge_viewed", "global_challenge_entry_started", "global_challenge_entry_failed",
  ]);
  await journey.getByRole("button", { name: "Refresh entry status" }).click();
  await expect(journey.getByRole("button", { name: "Try entry again" })).toBeEnabled();
  await journey.getByRole("button", { name: "Try entry again" }).click();
  await expect(journey.getByRole("status")).toContainText("You're entered. Next");
  expect(state.posts).toEqual([{ teamId: null }, { teamId: null }]);
  const events = await journeyEvents(page);
  expect(events.map(event => event.name)).toEqual([
    "global_challenge_viewed", "global_challenge_entry_started", "global_challenge_entry_failed",
    "global_challenge_entry_started", "global_challenge_entry_succeeded",
  ]);
  assertSafeEvents(events);
});

test("a team entry persists after reload without another entry request or success event", async ({ page }) => {
  const state = createState();
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await expect(journey.getByRole("combobox", { name: "Entry type or team" })).toBeEnabled();
  await journey.getByRole("combobox", { name: "Entry type or team" }).click();
  await page.getByRole("option", { name: "Journey team", exact: true }).click();
  await journey.getByRole("button", { name: "Enter challenge", exact: true }).click();
  await expect(journey.getByText("You're entered with Journey team.", { exact: false })).toBeVisible();
  expect(state.posts).toEqual([{ teamId: "journey-team" }]);
  const beforeReload = await journeyEvents(page);
  expect(beforeReload.filter(event => event.name === "global_challenge_entry_succeeded")).toEqual([
    { name: "global_challenge_entry_succeeded", data: { location: "challenge_detail", entry_type: "team", role: "participant", source: "direct", destination: "detail" } },
  ]);
  assertSafeEvents(beforeReload);
  await page.reload();
  await expect(journey.getByText("You're entered with Journey team.", { exact: false })).toBeVisible();
  await expect(journey.getByRole("button", { name: "Update team" })).toBeDisabled();
  expect(state.posts).toHaveLength(1);
  expect(await journeyEvents(page)).toEqual([
    { name: "global_challenge_viewed", data: { location: "challenge_detail", role: "participant", source: "direct", destination: "detail", entry_status: "entered", registration: "open" } },
  ]);
});

test("an existing entry updates team without a new-entry event and withdrawal requires confirmation and supports retry", async ({ page }) => {
  const state = createState();
  state.entry = { userId, teamId: null };
  state.entryFailures = 1;
  state.withdrawalFailures = 1;
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await expect(journey.getByRole("button", { name: "Update team" })).toBeDisabled();
  await journey.getByRole("combobox", { name: "Entry type or team" }).click();
  await page.getByRole("option", { name: "Journey team", exact: true }).click();
  await journey.getByRole("button", { name: "Update team" }).click();
  await expect(journey.getByRole("alert")).toBeVisible();
  expect(state.entry.teamId).toBeNull();
  await journey.getByRole("button", { name: "Try update again" }).click();
  await expect(journey.getByText("You're entered with Journey team.", { exact: false })).toBeVisible();
  expect(state.posts).toEqual([{ teamId: "journey-team" }, { teamId: "journey-team" }]);
  await expect(journey.getByRole("button", { name: "Update team" })).toBeDisabled();

  await journey.getByRole("button", { name: "Withdraw entry" }).click();
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.getByText("Withdraw your entry?", { exact: true })).toBeVisible();
  expect(state.withdrawals).toBe(0);
  await confirmation.getByRole("button", { name: "Keep as is" }).click();
  expect(state.withdrawals).toBe(0);
  await journey.getByRole("button", { name: "Withdraw entry" }).click();
  await confirmation.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(confirmation.getByRole("alert")).toContainText("We couldn't confirm your change.");
  expect(state.entry?.teamId).toBe("journey-team");
  await confirmation.getByRole("button", { name: "Try withdrawal again" }).click();
  await expect(confirmation).toBeHidden();
  await expect(journey.getByRole("status")).toContainText("Entry withdrawn.");
  await expect(journey.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
  expect(state.withdrawals).toBe(2);
  expect(state.entry).toBeNull();
  const events = await journeyEvents(page);
  expect(events.map(event => event.name)).toEqual([
    "global_challenge_viewed",
    "global_challenge_entry_update_started", "global_challenge_entry_update_failed",
    "global_challenge_entry_update_started", "global_challenge_entry_update_succeeded",
    "global_challenge_entry_withdrawal_started", "global_challenge_entry_withdrawal_failed",
    "global_challenge_entry_withdrawal_started", "global_challenge_entry_withdrawal_succeeded",
  ]);
  assertSafeEvents(events);
});

test("team loading and errors explicitly block entry until a successful team retry", async ({ page }) => {
  const state = createState();
  let releaseTeams!: () => void;
  state.teamsGate = new Promise(resolve => { releaseTeams = resolve; });
  state.teamFailures = 1;
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await expect(journey.getByText("Loading your eligible teams before you can choose an entry…")).toBeVisible();
  await expect(journey.getByRole("button", { name: "Enter challenge", exact: true })).toBeDisabled();
  releaseTeams();
  await expect(journey.getByRole("alert")).toContainText("Could not load your teams.");
  await expect(journey.getByRole("button", { name: "Enter challenge", exact: true })).toBeDisabled();
  await journey.getByRole("button", { name: "Retry loading teams" }).click();
  await expect(journey.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
  expect(state.posts).toHaveLength(0);
  expect((await journeyEvents(page)).map(event => event.name)).toEqual(["global_challenge_viewed"]);
});

for (const failedQuery of ["detailFailures", "listFailures"] as const) {
  test(`${failedQuery} blocks actions, then retry loads the challenge with one view event`, async ({ page }) => {
    const state = createState();
    state[failedQuery] = 1;
    await installJourney(page, state);
    await page.goto(`/global-challenges/${challengeId}`);
    await expect(page.getByRole("alert")).toContainText("Could not load this challenge or confirm your entry status.");
    await expect(page.getByRole("button", { name: "Enter challenge", exact: true })).toHaveCount(0);
    expect(await journeyEvents(page)).toHaveLength(0);
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(page.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
    expect((await journeyEvents(page)).map(event => event.name)).toEqual(["global_challenge_viewed"]);
  });
}

for (const status of ["draft", "cancelled", "finalized", "closed"] as const) {
  test(`${status} explains blocked entry and preserves owner-only controls`, async ({ page }) => {
    const state = createState();
    state.owner = status === "draft";
    state.challenge.status = status === "closed" ? "published" : status;
    state.challenge.phase = status === "closed" ? "active" : status;
    if (status === "closed") {
      state.challenge.startDate = "2020-10-01";
      state.challenge.endDate = "2020-10-14";
      state.entry = { userId, teamId: null };
    }
    await installJourney(page, state);
    await page.goto(`/global-challenges/${challengeId}`);
    const journey = page.getByTestId("challenge-entry-journey");
    await expect(journey.getByRole("status")).toContainText(status === "draft" ? "draft" : status === "cancelled" ? "cancelled" : status === "finalized" ? "finalized" : "Registration is closed");
    await expect(journey.getByRole("button", { name: /Enter challenge|Update team|Withdraw entry/ })).toHaveCount(0);
    if (state.owner) await expect(page.getByText("Owner controls", { exact: true })).toBeVisible();
    else await expect(page.getByText("Owner controls", { exact: true })).toBeHidden();
    if (state.entry) await expect(journey.getByText("Your registered choice is locked.", { exact: false })).toBeVisible();
    expect(state.posts).toHaveLength(0);
    assertSafeEvents(await journeyEvents(page));
  });
}

test("the SAST start-date cutoff closes entry and an already-open withdrawal confirmation", async ({ page }) => {
  const state = createState();
  state.challenge.startDate = "2099-10-02";
  state.entry = { userId, teamId: null };
  await page.clock.install({ time: new Date("2099-10-01T21:59:00.000Z") });
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await journey.getByRole("button", { name: "Withdraw entry" }).click();
  await page.clock.fastForward(60_100);
  const confirmation = page.getByRole("alertdialog");
  await expect(confirmation.getByRole("alert")).toContainText("Team changes and withdrawal are closed");
  await expect(confirmation.getByRole("button", { name: "Withdraw", exact: true })).toBeDisabled();
  await confirmation.getByRole("button", { name: "Keep as is" }).click();
  await expect(journey.getByText("Your registered choice is locked.", { exact: false })).toBeVisible();
  expect(state.withdrawals).toBe(0);
});

test("new entrants can join an active challenge, while existing entries stay locked", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-10-06T12:00:00.000Z"));
  const state = createState();
  state.challenge.id = "146c2824-b499-4d5c-bcb0-dde9a6d785db";
  state.challenge.startDate = "2026-10-01";
  state.challenge.endDate = "2026-10-14";
  state.challenge.registrationCutoffDate = "2026-10-07";
  state.challenge.phase = "active";
  await installJourney(page, state);
  await page.goto(`/global-challenges/${state.challenge.id}`);
  await expect(page.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
  state.challenge.id = challengeId;
  state.challenge.registrationCutoffDate = null;
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await expect(journey.getByText("you can still enter", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
  state.entry = { userId, teamId: null };
  await page.reload();
  await expect(journey.getByRole("status")).toContainText("Team changes and withdrawal are closed.");
  await expect(journey.getByText("Your registered choice is locked.", { exact: false })).toBeVisible();
  await expect(page.getByRole("button", { name: "Withdraw entry", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Update team", exact: true })).toHaveCount(0);
  expect(state.posts).toHaveLength(0);
});

test("an ended challenge points entrants to result review rather than activity that cannot count", async ({ page }) => {
  const state = createState();
  state.challenge.startDate = "2020-10-01";
  state.challenge.endDate = "2020-10-14";
  state.challenge.phase = "ended";
  state.entry = { userId, teamId: null };
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  await expect(journey.getByText("Next: review the standings below", { exact: false })).toBeVisible();
  await expect(journey.getByRole("link", { name: "Log an activity" })).toHaveCount(0);
  await expect(journey.getByRole("link", { name: "Connect a health device" })).toHaveCount(0);
  expect(state.posts).toHaveLength(0);
});

test("simpler experience uses approved assets, entry tiles, accessible standings and expandable rules", async ({ page }) => {
  const state = createState();
  await installJourney(page, state);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/global-challenges/${challengeId}`);
  const journey = page.getByTestId("challenge-entry-journey");
  const logo = page.locator(".fi-live-logo");
  await expect(logo).toHaveAttribute("src", "/fayaflex-logo.webp");
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  await expect(page.locator(".fi-hero")).toHaveCSS("background-image", /challenge-running-team\.png/);
  const photo = await page.request.get("/challenge-running-team.png");
  expect(photo.ok()).toBe(true);
  expect(photo.headers()["content-type"]).toContain("image/png");
  await expect(page.getByRole("heading", { name: /14 days\.\s*One good habit\./ })).toBeVisible();
  await journey.getByRole("button", { name: /With my team/ }).click();
  await expect(journey.getByRole("combobox")).toContainText("Journey team");
  await journey.getByRole("button", { name: /Just me/ }).click();
  await expect(journey.getByRole("combobox")).toContainText("Individual only");
  await journey.getByRole("button", { name: /With my team/ }).click();
  await journey.getByRole("button", { name: "Enter challenge", exact: true }).click();
  await expect(journey.getByText("You're entered with Journey team.", { exact: false })).toBeVisible();
  expect(state.posts).toEqual([{ teamId: "journey-team" }]);
  await expect(page.getByRole("tab", { name: "Individuals", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("No individual scores yet.")).toBeVisible();
  await page.getByRole("tab", { name: "Individuals", exact: true }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Teams", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("No team scores yet.")).toBeVisible();
  const rule = page.getByText("Only activity within the challenge dates counts.", { exact: true });
  await expect(rule).toBeHidden();
  await page.getByText("Read the full rules", { exact: true }).click();
  await expect(rule).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/challenge-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/challenge-desktop.png", fullPage: true });
});

test("owner can switch to normal view across list, detail and reload without changing permissions or entries", async ({ page }) => {
  const state = createState();
  state.owner = true;
  state.includeDraft = true;
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(page.getByText("Owner controls", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Normal view", exact: true }).click();
  await expect(page.getByText("Owner controls", { exact: true })).toBeHidden();
  await expect(page.getByRole("button", { name: "Enter challenge", exact: true })).toBeEnabled();
  await page.getByRole("link", { name: "All global challenges", exact: true }).click();
  await expect(page.getByRole("button", { name: "Normal view", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Create", exact: true })).toBeHidden();
  await expect(page.getByText("Private owner draft")).toBeHidden();
  await expect(page.getByRole("link").filter({ hasText: "Journey challenge" })).toBeVisible();
  expect(state.ownerReads).toBe(0);
  await page.reload();
  await expect(page.getByRole("button", { name: "Normal view", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Owner view", exact: true }).click();
  await expect(page.getByRole("button", { name: "Create", exact: true })).toBeVisible();
  await expect(page.getByText("Private owner draft")).toBeVisible();
  await expect.poll(() => state.ownerReads).toBeGreaterThan(0);
  await page.getByRole("link").filter({ hasText: "Journey challenge" }).click();
  await expect(page.getByText("Owner controls", { exact: true })).toBeVisible();
  expect(state.posts).toHaveLength(0);
  expect(state.withdrawals).toBe(0);
});

test("ordinary participants get matching global-list design without the owner switch", async ({ page }) => {
  const state = createState();
  await installJourney(page, state);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/global-challenges");
  await expect(page.getByRole("heading", { name: /Global challenges/i, level: 1 })).toBeVisible();
  await expect(page.locator(".fi-live-logo")).toHaveAttribute("src", "/fayaflex-logo.webp");
  await expect(page.locator(".fi-hero")).toHaveCSS("background-image", /challenge-running-team\.png/);
  await expect(page.getByRole("button", { name: "Owner view", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Normal view", exact: true })).toHaveCount(0);
  expect(state.ownerReads).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: "test-results/global-list-mobile.png", fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: "test-results/global-list-desktop.png", fullPage: true });
});

test("draft details are unavailable in normal view and restored in owner view", async ({ page }) => {
  const state = createState();
  state.owner = true;
  state.challenge.status = "draft";
  state.challenge.phase = "draft";
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}`);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Normal view", exact: true }).click();
  await expect(page.getByRole("heading", { name: "This draft is not visible in normal view" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Owner view", exact: true }).click();
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
});
test('direct entry and standings navigation focus the right sections without entering', async ({page}) => {
  const state = createState();
  await installJourney(page, state);
  await page.goto(`/global-challenges/${challengeId}#join`);
  await expect(page.locator('#join')).toBeFocused();
  expect((await journeyEvents(page))[0].data.source).toBe('direct_join');
  await page.evaluate(() => { window.location.hash='standings'; });
  await expect(page.locator('#standings')).toBeFocused();
  await page.goBack();
  await expect(page.locator('#join')).toBeFocused();
  await page.goForward();
  await expect(page.locator('#standings')).toBeFocused();
  await page.getByRole('tab',{name:'Teams',exact:true}).click();
  const events = await journeyEvents(page);
  expect(events.map(e=>e.name)).toEqual(['global_challenge_viewed','global_challenge_standings_opened','global_challenge_standings_opened']);
  assertSafeEvents(events);
  expect(state.posts).toEqual([]);
});
