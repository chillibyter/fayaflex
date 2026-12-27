import { test, expect, type Page } from "playwright/test";
import type { WorkoutShareCandidate } from "../../shared/workoutSharing";

const viewer = {
  id: "workout-composer-viewer", username: "crew-writer", firstName: "Rhea",
  lastName: "Vale", townId: "fixture-town",
};
const recordedWorkout: WorkoutShareCandidate = {
  id: "recorded-workout-1", workoutType: "strength_training",
  durationMinutes: 38, calories: 246,
  content: "Strength training session completed.",
  occurredAt: "2026-10-14T10:00:00Z",
};
const photo = {
  name: "composer-fixture.png", mimeType: "image/png",
  buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6V0AAAAASUVORK5CYII=", "base64"),
};

async function mockComposer(page: Page) {
  const state = {
    candidate: { ...recordedWorkout } as WorkoutShareCandidate | null,
    failSuggestions: false,
    failPosts: false,
    failUpload: false,
    created: true,
    holdSuggestions: false,
    holdPosts: false,
    releaseSuggestions: undefined as (() => void) | undefined,
    releasePosts: [] as Array<() => void>,
    suggestionReads: 0,
    feedReads: 0,
    uploads: 0,
    writes: [] as Array<{ method: string; path: string; body: unknown }>,
  };
  await page.addInitScript(id => {
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    // Capture privacy-safe analytics locally, never send test events to Umami.
    Object.defineProperty(window, "umami", {
      configurable: false,
      value: {
        track(name: string, data?: unknown) {
          const events = JSON.parse(sessionStorage.getItem("composer-test-events") || "[]");
          events.push({ name, data });
          sessionStorage.setItem("composer-test-events", JSON.stringify(events));
        },
      },
    });
  }, viewer.id);
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({
      status, contentType: "application/json", body: JSON.stringify(body),
    });
    if (path === "/api/auth/user") return reply(viewer);
    if (path === "/api/activation/progress") return reply({
      hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2,
    });
    if (path === "/api/team-feed") {
      state.feedReads += 1;
      return reply({ items: [], nextCursor: null });
    }
    if (path === "/api/workout-share-candidates") {
      state.suggestionReads += 1;
      if (state.holdSuggestions) await new Promise<void>(resolve => { state.releaseSuggestions = resolve; });
      return state.failSuggestions
        ? reply({ message: "private candidate error" }, 503)
        : reply({ candidate: state.candidate });
    }
    if (path === "/api/upload/feed-image") {
      state.uploads += 1;
      return state.failUpload
        ? reply({ message: "private upload failure" }, 503)
        : reply({ url: "/uploads/composer-fixture.png" });
    }
    if (request.method() === "POST" && (
      path === "/api/feed/posts" || /^\/api\/workout-share-candidates\/[^/]+\/share$/.test(path)
    )) {
      state.writes.push({ method: request.method(), path, body: request.postDataJSON() });
      if (state.holdPosts) await new Promise<void>(resolve => state.releasePosts.push(resolve));
      if (state.failPosts) return reply({ message: "private post failure" }, 503);
      return path === "/api/feed/posts"
        ? reply({ id: "new-normal-post" })
        : reply({ id: "confirmed-workout-post", created: state.created });
    }
    if (path === "/api/feed/top-burner-today") return reply({ userId: null, calories: 0 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path === "/api/garmin/status") return reply({ enabled: false });
    return reply([]);
  });
  return state;
}

async function postEvents(page: Page): Promise<Array<{ name: string; data: unknown }>> {
  return page.evaluate(() => JSON.parse(sessionStorage.getItem("composer-test-events") || "[]")
    .filter((event: { name: string }) => event.name === "post_created"));
}

test("deferred suggestions never clobber typed text or photos and normal posts keep their existing endpoint", async ({ page }) => {
  const state = await mockComposer(page);
  state.holdSuggestions = true;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  const caption = composer.getByTestId("input-compose");
  await expect(composer.getByRole("status")).toContainText("Checking for a recorded workout");
  await caption.fill("A steady start with the team.");
  await composer.getByTestId("input-file-feed").setInputFiles(photo);
  const originalPreview = await composer.getByAltText("Preview").getAttribute("src");
  await expect.poll(() => !!state.releaseSuggestions).toBe(true);
  state.holdSuggestions = false;
  state.releaseSuggestions!();
  await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
  await expect(caption).toHaveValue("A steady start with the team.");
  await expect(composer.getByAltText("Preview")).toHaveAttribute("src", originalPreview!);
  await expect(composer.getByRole("button", { name: "Use workout", exact: true })).toBeDisabled();
  expect(state.writes).toHaveLength(0);
  expect(state.uploads).toBe(0);
  const feedReads = state.feedReads;
  const suggestionReads = state.suggestionReads;
  await composer.getByTestId("button-post").click();
  await expect(composer).toContainText("Posted successfully.");
  expect(state.writes).toEqual([{
    method: "POST", path: "/api/feed/posts",
    body: { content: "A steady start with the team.", imageUrl: "/uploads/composer-fixture.png" },
  }]);
  expect(state.uploads).toBe(1);
  await expect.poll(() => state.feedReads).toBeGreaterThan(feedReads);
  await expect.poll(() => state.suggestionReads).toBeGreaterThan(suggestionReads);
  await expect(caption).toHaveValue("");
  await expect(composer.getByAltText("Preview")).toHaveCount(0);
});

test("the caption stays empty until Use workout, binds edited captions to sharing, and waits for confirmation", async ({ page }) => {
  const state = await mockComposer(page);
  state.holdPosts = true;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  await expect(composer).toContainText("Share your strength training session (38 min, 246 cal)?");
  await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
  await expect(composer.getByTestId("input-compose")).toHaveValue("");
  await composer.getByRole("button", { name: "Use workout", exact: true }).click();
  await expect(composer.getByTestId("input-compose")).toHaveValue(recordedWorkout.content);
  expect(state.writes).toHaveLength(0);
  await composer.getByTestId("input-compose").fill("A steady session with the crew.");
  const suggestionReads = state.suggestionReads;
  state.candidate = { ...recordedWorkout, id: "a-different-recorded-workout", content: "A later recorded session." };
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => state.suggestionReads).toBeGreaterThan(suggestionReads);
  await expect(composer.getByTestId("input-compose")).toHaveValue("A steady session with the crew.");
  const submit = composer.getByTestId("button-post");
  await submit.focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => state.writes.length).toBe(1);
  await submit.evaluate(button => { (button as HTMLButtonElement).click(); (button as HTMLButtonElement).click(); });
  expect(state.writes).toEqual([{
    method: "POST", path: "/api/workout-share-candidates/recorded-workout-1/share",
    body: { content: "A steady session with the crew.", imageUrl: null },
  }]);
  await expect(composer.getByTestId("input-compose")).toHaveValue("A steady session with the crew.");
  expect(await postEvents(page)).toEqual([]);
  state.releasePosts.shift()!();
  await expect(composer).toContainText("Posted successfully.");
  expect(await postEvents(page)).toEqual([{ name: "post_created", data: { location: "team_feed" } }]);
  await expect(composer.getByTestId("input-compose")).toHaveValue("");
});

test("already-shared confirmation keeps the draft and photo without permitting an accidental generic repost", async ({ page }) => {
  const state = await mockComposer(page);
  state.created = false;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  const caption = composer.getByTestId("input-compose");
  await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
  await expect(caption).toHaveValue("");
  await composer.getByRole("button", { name: "Use workout", exact: true }).click();
  await expect(caption).toHaveValue(recordedWorkout.content);
  await caption.fill("Keeping this caption for later.");
  await composer.getByTestId("input-file-feed").setInputFiles(photo);
  const preview = await composer.getByAltText("Preview").getAttribute("src");
  await composer.getByTestId("button-post").click();
  await expect(composer).toContainText("This workout is already shared.");
  await expect(caption).toHaveValue("Keeping this caption for later.");
  await expect(composer.getByAltText("Preview")).toHaveAttribute("src", preview!);
  await expect(composer.getByTestId("button-post")).toBeDisabled();
  expect(state.writes).toHaveLength(1);
  expect(await postEvents(page)).toEqual([]);
  await composer.getByRole("button", { name: "Write a normal update", exact: true }).click();
  await expect(caption).toHaveValue("Keeping this caption for later.");
  await expect(composer.getByTestId("button-post")).toBeEnabled();
  // Only this explicit choice and a second submit may create a normal update.
  expect(state.writes).toHaveLength(1);
  await composer.getByTestId("button-post").click();
  await expect(composer).toContainText("Posted successfully.");
  expect(state.writes[1]).toEqual({
    method: "POST", path: "/api/feed/posts",
    body: { content: "Keeping this caption for later.", imageUrl: "/uploads/composer-fixture.png" },
  });
  expect(await postEvents(page)).toHaveLength(1);
});

test("failed sharing keeps the binding and draft; timeline recovery refreshes the new query prefix", async ({ page }) => {
  const state = await mockComposer(page);
  state.failPosts = true;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
  await expect(composer.getByTestId("input-compose")).toHaveValue("");
  await composer.getByRole("button", { name: "Use workout", exact: true }).click();
  await expect(composer.getByTestId("input-compose")).toHaveValue(recordedWorkout.content);
  await composer.getByTestId("button-post").click();
  await expect(composer.getByRole("alert")).toContainText("Your draft has been kept");
  await expect(composer.getByTestId("input-compose")).toHaveValue(recordedWorkout.content);
  expect(await postEvents(page)).toEqual([]);
  const reads = state.feedReads;
  await composer.getByRole("button", { name: "Refresh timeline without losing draft" }).click();
  await expect.poll(() => state.feedReads).toBeGreaterThan(reads);
  await expect(composer).toContainText("Timeline refreshed.");
  await expect(composer.getByTestId("input-compose")).toHaveValue(recordedWorkout.content);
  state.failPosts = false;
  await composer.getByTestId("button-post").click();
  await expect(composer).toContainText("Posted successfully.");
  expect(state.writes.map(write => write.path)).toEqual([
    "/api/workout-share-candidates/recorded-workout-1/share",
    "/api/workout-share-candidates/recorded-workout-1/share",
  ]);
  expect(await postEvents(page)).toEqual([{ name: "post_created", data: { location: "team_feed" } }]);
  await expect(page.locator("body")).not.toContainText("private post failure");
});

test("a failed suggestions request stays honest, permits normal posting and has a working retry", async ({ page }) => {
  const state = await mockComposer(page);
  state.failSuggestions = true;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  await expect(composer.getByRole("status")).toContainText("Workout suggestions couldn't be loaded");
  await composer.getByTestId("input-compose").fill("An update without a workout.");
  await composer.getByTestId("button-post").click();
  await expect(composer).toContainText("Posted successfully.");
  expect(state.writes[0]).toEqual({
    method: "POST", path: "/api/feed/posts",
    body: { content: "An update without a workout.", imageUrl: null },
  });
  await composer.getByTestId("input-compose").fill("Keep this new draft.");
  state.failSuggestions = false;
  await composer.getByRole("button", { name: "Retry workout suggestions" }).click();
  await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
  await expect(composer.getByTestId("input-compose")).toHaveValue("Keep this new draft.");
  await expect(composer.getByRole("button", { name: "Use workout", exact: true })).toBeDisabled();
  await expect(page.locator("body")).not.toContainText("private candidate error");
});

test("generic drafts require an explicit clear before using a suggestion; Not now restores the empty draft", async ({ page }) => {
  const state = await mockComposer(page);
  state.holdSuggestions = true;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  await composer.getByTestId("input-compose").fill("An existing draft.");
  await expect.poll(() => !!state.releaseSuggestions).toBe(true);
  state.holdSuggestions = false;
  state.releaseSuggestions!();
  await expect(composer.getByRole("button", { name: "Use workout", exact: true })).toBeDisabled();
  await composer.getByRole("button", { name: "Clear draft", exact: true }).click();
  await composer.getByRole("button", { name: "Use workout", exact: true }).click();
  await expect(composer.getByTestId("input-compose")).toHaveValue(recordedWorkout.content);
  await composer.getByRole("button", { name: "Not now", exact: true }).click();
  await expect(composer.getByTestId("input-compose")).toHaveValue("");
  await expect(composer.getByTestId("workout-suggestion")).toHaveCount(0);
  const reads = state.suggestionReads;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => state.suggestionReads).toBeGreaterThan(reads);
  await expect(composer.getByTestId("workout-suggestion")).toHaveCount(0);
  expect(state.writes).toHaveLength(0);
});

test("empty, long, offline and upload-failed drafts never submit or lose their contents", async ({ page }) => {
  const state = await mockComposer(page);
  state.candidate = null;
  await page.goto("/feed");
  const composer = page.getByTestId("compose-box");
  const caption = composer.getByTestId("input-compose");
  await composer.getByTestId("button-post").click();
  await expect(composer.getByRole("alert")).toContainText("Write a caption or attach a photo");
  await caption.fill("x".repeat(2001));
  await composer.getByTestId("button-post").click();
  await expect(composer.getByRole("alert")).toContainText("Shorten it to 2,000 characters");
  await expect(caption).toHaveValue("x".repeat(2001));
  await caption.fill("Keep my draft.");
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { configurable: true, value: false }));
  await composer.getByTestId("button-post").click();
  await expect(composer.getByRole("alert")).toContainText("You're offline");
  await expect(caption).toHaveValue("Keep my draft.");
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { configurable: true, value: true }));
  state.failUpload = true;
  await composer.getByTestId("input-file-feed").setInputFiles(photo);
  await composer.getByTestId("button-post").click();
  await expect(composer.getByRole("alert")).toContainText("Your photo could not be uploaded");
  await expect(caption).toHaveValue("Keep my draft.");
  await expect(composer.getByAltText("Preview")).toBeVisible();
  expect(state.writes).toHaveLength(0);
  expect(await postEvents(page)).toEqual([]);
  await composer.getByRole("button", { name: "Remove attached photo" }).click();
  await expect(composer.getByAltText("Preview")).toHaveCount(0);
});

test("workout-first composer supports keyboard dismissal and fits mobile in both themes", async ({ page }) => {
  const state = await mockComposer(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/feed");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const composer = page.getByTestId("compose-box");
    await expect(composer.getByTestId("workout-suggestion")).toBeVisible();
    await expect(composer.getByTestId("input-compose")).toHaveValue("");
    await composer.screenshot({ path: `/tmp/workout-composer-${theme}.png` });
    await page.setViewportSize({ width: 320, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.setViewportSize({ width: 390, height: 844 });
    const dismiss = composer.getByRole("button", { name: "Not now", exact: true });
    await dismiss.focus();
    await page.keyboard.press("Enter");
    await expect(composer.getByTestId("input-compose")).toHaveValue("");
    await expect(composer.getByTestId("workout-suggestion")).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(state.writes).toHaveLength(0);
});
