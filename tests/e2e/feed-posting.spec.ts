import { test, expect, type Page } from "playwright/test";

async function setup(page: Page) {
  const user = { id: "feed-test", username: "feed-test", firstName: "Test", townId: "town" };
  const state = { posts: 0, uploads: 0, status: 201, uploadStatus: 200, invalid: false, hold: false, holdUpload: false, rows: [] as any[] };
  let release = () => {};
  let releaseUpload = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  const uploadGate = new Promise<void>(resolve => { releaseUpload = resolve; });
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_feed-test", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_feed-test", "true");
    localStorage.setItem("fayaflex_activation_deferred_feed-test", "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let body: unknown = [];
    if (path === "/api/auth/user") body = user;
    if (path === "/api/activities") body = [{ id: "existing", date: "2026-10-04", calories: 100 }];
    if (path === "/api/feed/top-burner-today") body = { userId: null, calories: 0 };
    if (path === "/api/feed") body = state.rows;
    if (path.startsWith("/api/feed/posts/") && route.request().method() === "DELETE") {
      state.rows = state.rows.filter(post => post.id !== path.split("/").pop());
      return route.fulfill({ json: { success: true } });
    }
    if (path === "/api/upload/feed-image") {
      state.uploads++;
      if (state.holdUpload) await uploadGate;
      return route.fulfill({ status: state.uploadStatus, json: state.uploadStatus === 200 ? { url: "/fayaflex-logo.webp" } : { message: "Upload failed" } });
    }
    if (path === "/api/feed/posts" && route.request().method() === "POST") {
      state.posts++;
      if (state.hold) await gate;
      if (state.status !== 201) return route.fulfill({ status: state.status, json: { message: "Request failed" } });
      const post = { id: "created-post", userId: user.id, ...route.request().postDataJSON(), user, createdAt: new Date().toISOString(), likeCount: 0, commentCount: 0, likedByMe: false };
      if (!state.invalid) state.rows = [post];
      return route.fulfill({ status: 201, json: state.invalid ? {} : post });
    }
    await route.fulfill({ json: body });
  });
  await page.goto("/feed");
  await expect(page.getByTestId("input-compose")).toBeVisible();
  return { state, release, releaseUpload };
}

test("empty and overlong captions explain what to fix without sending", async ({ page }) => {
  const { state } = await setup(page);
  await page.getByTestId("button-post").click();
  await expect(page.getByRole("alert")).toContainText("Write a caption or attach a photo");
  await page.getByTestId("input-compose").fill("a".repeat(2001));
  await page.getByTestId("button-post").click();
  await expect(page.getByRole("alert")).toContainText("2,000 characters");
  expect(state.posts).toBe(0);
});

test("official posts use the brand identity and remain deletable by their approver", async ({ page }) => {
  const { state } = await setup(page);
  state.rows = [{
    id: "faya-october-2026-prize-reminder", userId: "fayaflex-official",
    isOfficial: true, canDelete: true, content: "Keep your watch charged. Keep moving!",
    user: { id: "fayaflex-official", username: "FayaFlex", firstName: "FayaFlex", lastName: null, profileImageUrl: "/fayaflex-logo.png", team: null },
    createdAt: new Date().toISOString(), likeCount: 0, commentCount: 0, likedByMe: false,
  }];
  await page.reload();
  const card = page.getByTestId("feed-card-faya-october-2026-prize-reminder");
  await expect(card.getByTestId("text-author-faya-october-2026-prize-reminder")).toHaveText("FayaFlex");
  await expect(card.getByText("Official", { exact: true })).toBeVisible();
  await expect(card.getByRole("img", { name: "FayaFlex", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "test-results/official-announcement.png" });
  await card.getByTestId("button-delete-post-faya-october-2026-prize-reminder").click();
  await expect(card).toHaveCount(0);
  expect(state.rows).toHaveLength(0);
});
test("pending state locks draft and repeated clicks; success is explicit and appears in feed", async ({ page }) => {
  const { state, release } = await setup(page);
  state.hold = true;
  await page.getByTestId("input-compose").fill("My new workout update");
  await page.getByTestId("button-post").click();
  await expect(page.getByTestId("compose-box").getByRole("status")).toContainText("Publishing your post");
  await expect(page.getByTestId("input-compose")).toBeDisabled();
  await expect(page.getByTestId("button-post")).toBeDisabled();
  release();
  await expect(page.getByTestId("compose-box").getByRole("status")).toContainText("Posted successfully");
  await expect(page.getByTestId("input-compose")).toHaveValue("");
  await expect(page.getByText("My new workout update", { exact: true })).toBeVisible();
  expect(state.posts).toBe(1);
});
for (const status of [401, 403, 400, 500]) {
  test(`HTTP ${status} explains failure and preserves the draft`, async ({ page }) => {
    const { state } = await setup(page);
    state.status = status;
    await page.getByTestId("input-compose").fill("Keep this draft");
    await page.getByTestId("button-post").click();
    const alert = page.getByTestId("compose-box").getByRole("alert");
    await expect(alert).toContainText(status === 401 ? "session has expired" : status === 403 ? "permission" : status === 400 ? "rejected" : "couldn't confirm");
    await expect(page.getByTestId("input-compose")).toHaveValue("Keep this draft");
    await page.getByRole("button", { name: "Refresh timeline without losing draft" }).click();
    await expect(alert).toContainText("Timeline refreshed");
    await expect(page.getByTestId("input-compose")).toHaveValue("Keep this draft");
    expect(state.posts).toBe(1);
  });
}
test("photo upload failure shows its own state and never submits a partial post", async ({ page }) => {
  const { state, releaseUpload } = await setup(page);
  state.holdUpload = true;
  state.uploadStatus = 413;
  await page.getByTestId("input-compose").fill("Photo draft");
  await page.getByTestId("input-file-feed").setInputFiles("client/public/fayaflex-logo.png");
  await page.getByTestId("button-post").click();
  await expect(page.getByTestId("compose-box").getByRole("status")).toContainText("Uploading your photo");
  await expect(page.getByTestId("button-remove-image")).toBeDisabled();
  releaseUpload();
  await expect(page.getByTestId("compose-box").getByRole("alert")).toContainText("photo is too large");
  await expect(page.getByTestId("input-compose")).toHaveValue("Photo draft");
  await expect(page.getByTestId("button-remove-image")).toBeVisible();
  expect(state.posts).toBe(0);
});
test("photo-only posts succeed and malformed post acknowledgements never claim success", async ({ page }) => {
  const { state } = await setup(page);
  await page.getByTestId("input-file-feed").setInputFiles("client/public/fayaflex-logo.png");
  await page.getByTestId("button-post").click();
  await expect(page.getByTestId("compose-box").getByRole("status")).toContainText("Posted successfully");
  expect(state.uploads).toBe(1);
  state.invalid = true;
  await page.getByTestId("input-compose").fill("Not confirmed");
  await page.getByTestId("button-post").click();
  await expect(page.getByTestId("compose-box").getByRole("alert")).toContainText("couldn't confirm");
  await expect(page.getByTestId("input-compose")).toHaveValue("Not confirmed");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/feed-post-feedback-mobile.png" });
});