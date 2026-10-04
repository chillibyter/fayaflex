import { test, expect, type Page } from "playwright/test";

async function setup(page: Page, owner = true) {
  const state = { applied: false, writes: 0, failAfterSave: false, unavailable: false };
  await page.addInitScript(() => {
    for (const prefix of ["fayaflex_onboarding_seen_", "fayaflex_profile_gate_complete_", "fayaflex_activation_deferred_"]) {
      localStorage.setItem(`${prefix}correction-test`, "true");
    }
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.includes("campaigns")) return route.fulfill({ status: 503, json: { message: "Unavailable in this test" } });
    let body: unknown = [];
    if (path === "/api/auth/user") body = { id: "correction-test", username: "Test", firstName: "Test", townId: "town", isPlatformOwner: owner };
    if (path === "/api/activities") body = [{ id: "existing", date: "2026-10-04", calories: 100 }];
    if (path === "/api/global-challenges") body = { challenges: [], currentUserId: "correction-test", canManage: owner };
    if (path === "/api/activity-corrections/boxing-199") {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({ confirmation: "REMOVE_BOXING_199_AND_POST", postId: "boxing-post" });
        state.writes++;
        state.applied = true;
        if (state.failAfterSave) return route.abort("failed");
      }
      body = { status: state.applied ? "applied" : state.unavailable ? "unavailable" : "ready", date: "2026-10-04", source: "apple_health", calories: 199, before: 1091, after: 892, postId: "boxing-post" };
    }
    return route.fulfill({ json: body });
  });
  return state;
}

test("owner explicitly confirms the exact deduction and removal; reload cannot reapply", async ({ page }) => {
  const state = await setup(page);
  await page.goto("/global-challenges");
  const card = page.getByTestId("boxing-correction");
  await expect(card.getByText(/Before: 1,091 calories.*After: 892 calories/)).toBeVisible();
  expect(state.writes).toBe(0);
  await card.getByRole("button", { name: "Review correction" }).click();
  await expect(page.getByRole("dialog")).toContainText("deletes the boxing timeline post");
  await page.getByRole("dialog").getByRole("button", { name: "Not now" }).click();
  expect(state.writes).toBe(0);
  await card.getByRole("button", { name: "Review correction" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove 199 calories and boxing post" }).click();
  await expect(card.getByRole("status")).toContainText("Correction applied");
  await page.reload();
  await expect(card.getByRole("button", { name: "Correction applied", exact: true })).toBeDisabled();
  expect(state.writes).toBe(1);
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/boxing-correction.png" });
});

test("lost confirmation blocks retry and status refresh discovers saved correction", async ({ page }) => {
  const state = await setup(page);
  state.failAfterSave = true;
  await page.goto("/global-challenges");
  const card = page.getByTestId("boxing-correction");
  await card.getByRole("button", { name: "Review correction" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Remove 199 calories and boxing post" }).click();
  await expect(dialog.getByRole("alert")).toContainText("uncertain");
  await expect(dialog.getByRole("button", { name: "Remove 199 calories and boxing post" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Not now" }).click();
  await card.getByRole("button", { name: "Refresh correction status" }).click();
  await expect(card.getByRole("status")).toContainText("Correction applied");
  expect(state.writes).toBe(1);
});

test("members have no correction controls", async ({ page }) => {
  await setup(page, false);
  await page.goto("/global-challenges");
  await expect(page.getByRole("heading", { name: "Global challenges" })).toBeVisible();
  await expect(page.getByTestId("boxing-correction")).toHaveCount(0);
});

test("unmatched workouts cannot be corrected", async ({ page }) => {
  const state = await setup(page);
  state.unavailable = true;
  await page.goto("/global-challenges");
  const card = page.getByTestId("boxing-correction");
  await expect(card.getByRole("status")).toContainText("not available");
  await expect(card.getByRole("button", { name: "Review correction" })).toBeDisabled();
  expect(state.writes).toBe(0);
});