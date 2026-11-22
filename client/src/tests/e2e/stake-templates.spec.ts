import { test, expect, type Page } from "playwright/test";
import { STAKE_TEMPLATES } from "../../components/stake-templates.data";

const userId = "stake-template-member";
async function fixture(page: Page, team = false) {
  const state = { posts: [] as Record<string, unknown>[], reads: 0, fail: false, opponentError: false, hold: false, releases: [] as (() => void)[] };
  await page.addInitScript(id => {
    for (const key of ["onboarding_seen", "profile_gate_complete", "pulse_setup_dismissed"])
      localStorage.setItem(`fayaflex_${key}_${id}`, "true");
    const events: unknown[] = [];
    Object.assign(window, { stakeEvents: events });
    Object.defineProperty(window, "umami", { value: { track(name: string, data: unknown) { events.push({ name, data }); } } });
  }, userId);
  await page.route("**/api/**", async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    const reply = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "POST" && path === "/api/stakes") {
      state.posts.push(req.postDataJSON());
      if (state.hold) await new Promise<void>(resolve => state.releases.push(resolve));
      return state.fail ? reply({ message: "Try again later" }, 503) : reply({ id: "created-stake" }, 201);
    }
    if (req.method() !== "GET") throw new Error(`Unexpected write: ${req.method()} ${path}`);
    if (path === "/api/auth/user") return reply({ id: userId, username: "lebo", firstName: "Lebo", lastName: "Mokoena", townId: "cape-town" });
    if (path === "/api/teams") return reply([{ id: "host", name: "Promenade Crew" }, { id: "rival", name: "Mountain Crew" }]);
    if (path === "/api/teams/host") return reply({ id: "host", name: "Promenade Crew", ownerId: userId });
    if (path === "/api/leaderboard/teams") {
      state.reads++;
      return state.opponentError ? reply({ message: "Unavailable" }, 503) : reply([
        { teamId: "host", name: "Promenade Crew" }, { teamId: "rival", name: "Mountain Crew" },
      ]);
    }
    if (path === "/api/activation/progress") return reply({ hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2 });
    if (path === "/api/app-notifications/unread-count") return reply({ count: 0 });
    if (path.includes("/messages")) return reply([]);
    return reply([]);
  });
  await page.goto(team ? "/teams/host" : "/stakes");
  await page.getByTestId(team ? "button-create-stake-team" : "button-create-stake").click();
  await expect(page.getByRole("heading", { name: "Start a stake" })).toBeVisible();
  return state;
}
const title = (page: Page) => page.getByTestId("input-stake-title");
const submit = (page: Page) => page.getByTestId("button-submit-stake");
async function host(page: Page, name = "Promenade Crew") {
  await page.getByTestId("select-stake-host-team").click();
  await page.getByRole("option", { name, exact: true }).click();
}
async function templates(page: Page) {
  await page.getByTestId("button-stake-templates").click();
  await expect(page.getByTestId("stake-templates")).toBeVisible();
}
async function pick(page: Page, id: string) {
  await templates(page);
  await page.getByTestId(`stake-template-${id}`).click();
}

test("all seven noncash templates prefill only review fields and never POST", async ({ page }) => {
  const state = await fixture(page);
  expect(STAKE_TEMPLATES).toHaveLength(7);
  expect(STAKE_TEMPLATES.map(t => t.durationDays)).toEqual([7, 7, 3, 14, 7, 14, 5]);
  await host(page);
  for (let index = 0; index < STAKE_TEMPLATES.length; index++) {
    const template = STAKE_TEMPLATES[index];
    await pick(page, template.id);
    if (index > 0) await page.getByRole("button", { name: "Replace fields", exact: true }).click();
    await expect(title(page)).toHaveValue(template.title);
    await expect(page.getByTestId("input-stake-amount")).toHaveValue(template.stakeAmount);
    await expect(page.getByTestId("textarea-stake-description")).toHaveValue(template.notes);
    await expect(page.getByTestId("input-stake-duration")).toHaveValue(String(template.durationDays));
    await expect(page.getByTestId("select-stake-host-team")).toContainText("Promenade Crew");
    await expect(submit(page)).toBeEnabled();
    expect(state.posts).toEqual([]);
  }
  expect(state.reads).toBe(0);
});

test("creation telemetry measures only a confirmed stake and prevents pending duplicate submission", async ({ page }) => {
  const state = await fixture(page);
  state.fail = true;
  await host(page);
  await title(page).fill("Private stake title");
  const events = () => page.evaluate(() => (window as any).stakeEvents.filter((event: any) => event.name === "stake_set"));
  await submit(page).click();
  await expect.poll(() => state.posts.length).toBe(1);
  await expect(submit(page)).toBeEnabled();
  expect(await events()).toEqual([]);
  state.fail = false;
  state.hold = true;
  await submit(page).click();
  await expect.poll(() => state.posts.length).toBe(2);
  await expect(submit(page)).toBeDisabled();
  expect(await events()).toEqual([]);
  state.releases.forEach(release => release());
  await expect.poll(events).toEqual([{ name: "stake_set", data: { location: "stake" } }]);
  await page.getByTestId("button-create-stake").click();
  expect(await events()).toHaveLength(1);
  expect(state.posts).toHaveLength(2);
});

test("custom, back, Escape and overwrite cancellation preserve edited draft and focus", async ({ page }) => {
  const state = await fixture(page);
  await title(page).fill("My edited challenge");
  await page.getByTestId("input-stake-duration").fill("11");
  await templates(page);
  await page.getByRole("button", { name: "Back to draft" }).click();
  await expect(page.getByTestId("button-stake-templates")).toBeFocused();
  await templates(page);
  await page.keyboard.press("Escape");
  await expect(title(page)).toHaveValue("My edited challenge");
  await pick(page, "bragging");
  await expect(page.getByRole("alertdialog")).toContainText("replaces your title, reward, notes and duration");
  await page.getByRole("button", { name: "Keep my draft" }).click();
  await page.getByTestId("stake-template-custom").click();
  await expect(title(page)).toHaveValue("My edited challenge");
  await expect(page.getByTestId("input-stake-duration")).toHaveValue("11");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByTestId("button-create-stake").click();
  await expect(title(page)).toHaveValue("My edited challenge");
  expect(state.posts).toEqual([]);
});

test("edited template payload, API failure retains draft, pending duplicate prevention and success reset", async ({ page }) => {
  const state = await fixture(page);
  await host(page);
  await pick(page, "playlist");
  await title(page).fill("Our coastal playlist");
  await page.getByTestId("input-stake-amount").fill("Winner chooses two songs");
  await page.getByTestId("textarea-stake-description").fill("Keep every song family-friendly.");
  await page.getByTestId("input-stake-duration").fill("9");
  state.fail = true;
  await submit(page).click();
  await expect(page.getByText("Try again later", { exact: false })).toBeVisible();
  await expect(title(page)).toHaveValue("Our coastal playlist");
  await expect(page.getByTestId("button-stake-templates")).toHaveText("Change template");
  expect(state.posts[0]).toEqual({
    teamId: "host", opponentTeamId: null, title: "Our coastal playlist",
    stakeAmount: "Winner chooses two songs", description: "Keep every song family-friendly.",
    durationDays: 9, metric: "calories",
  });
  state.fail = false;
  state.hold = true;
  await submit(page).click();
  await expect(submit(page)).toBeDisabled();
  await submit(page).evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
  await expect.poll(() => state.posts.length).toBe(2);
  state.hold = false;
  for (const release of state.releases.splice(0)) release();
  await expect(page.getByRole("heading", { name: "Start a stake" })).not.toBeVisible();
  await page.getByTestId("button-create-stake").click();
  await expect(title(page)).toHaveValue("");
  await expect(page.getByTestId("input-stake-amount")).toHaveValue("");
  await expect(page.getByTestId("textarea-stake-description")).toHaveValue("");
  await expect(page.getByTestId("button-stake-templates")).toHaveText("Choose a template");
  await expect(submit(page)).toBeDisabled();
});

test("validation rejects missing host, short title and noninteger/out-of-range duration; custom submits explicitly", async ({ page }) => {
  const state = await fixture(page);
  await pick(page, "custom");
  await title(page).fill("ab");
  await host(page);
  await expect(submit(page)).toBeDisabled();
  await title(page).fill("Custom team challenge");
  for (const value of ["", "0", "61", "2.5"]) {
    await page.getByTestId("input-stake-duration").fill(value);
    await expect(submit(page)).toBeDisabled();
  }
  await page.getByTestId("input-stake-duration").fill("60");
  await expect(submit(page)).toBeEnabled();
  expect(state.posts).toEqual([]);
  await submit(page).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0]).toMatchObject({ title: "Custom team challenge", durationDays: 60, metric: "calories" });
});

test("inter-team lazy loading, recoverable error, selection preservation and same-team guard", async ({ page }) => {
  const state = await fixture(page);
  await host(page);
  await pick(page, "route");
  expect(state.reads).toBe(0);
  state.opponentError = true;
  await page.getByTestId("switch-inter-team").click();
  await expect(page.getByText("Opponent teams could not be loaded. Your draft is safe.")).toBeVisible();
  await expect(submit(page)).toBeDisabled();
  state.opponentError = false;
  await page.getByRole("button", { name: "Retry opponents" }).click();
  await page.getByTestId("select-stake-opponent-team").click();
  await expect(page.getByRole("option", { name: "Promenade Crew" })).toHaveCount(0);
  await page.getByRole("option", { name: "Mountain Crew" }).click();
  await pick(page, "captain");
  await page.getByRole("button", { name: "Replace fields", exact: true }).click();
  await expect(page.getByTestId("select-stake-opponent-team")).toContainText("Mountain Crew");
  await expect(page.getByTestId("switch-inter-team")).toBeChecked();
  await host(page, "Mountain Crew");
  await expect(submit(page)).toBeDisabled();
  await expect(page.getByText("Choose an opponent different from your host team.")).toBeVisible();
  await host(page);
  expect(state.posts).toEqual([]);
  await submit(page).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0]).toMatchObject({ teamId: "host", opponentTeamId: "rival", metric: "calories" });
});

test("real TeamLeaderboard locked host stays scoped through templates and custom", async ({ page }) => {
  const state = await fixture(page, true);
  await expect(page.getByTestId("select-stake-host-team")).toHaveCount(0);
  await pick(page, "cheer");
  await pick(page, "custom");
  await expect(title(page)).toHaveValue("The cheer squad challenge");
  await page.getByTestId("switch-inter-team").click();
  await page.getByTestId("select-stake-opponent-team").click();
  await expect(page.getByRole("option", { name: "Promenade Crew" })).toHaveCount(0);
  await page.getByRole("option", { name: "Mountain Crew" }).click();
  expect(state.posts).toEqual([]);
  await submit(page).click();
  await expect.poll(() => state.posts.length).toBe(1);
  expect(state.posts[0]).toMatchObject({ teamId: "host", opponentTeamId: "rival", durationDays: 5, metric: "calories" });
});

for (const theme of ["light", "dark"]) for (const width of [320, 390]) {
  test(`sheet and review fit ${theme} ${width}px with keyboard and 44px targets`, async ({ page }) => {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const state = await fixture(page);
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await templates(page);
    const sheet = page.getByTestId("stake-templates");
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    for (const button of await sheet.getByRole("button").all()) {
      const bounds = (await button.boundingBox())!;
      expect(bounds.height).toBeGreaterThanOrEqual(44);
      expect(bounds.width).toBeGreaterThanOrEqual(44);
    }
    await page.screenshot({ path: `/tmp/stake-templates-${theme}-${width}.png`, fullPage: true });
    const back = sheet.getByRole("button", { name: "Back to draft" });
    await back.scrollIntoViewIfNeeded();
    await back.click({ trial: true });
    expect(await back.evaluate(el => {
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return !!hit && el.contains(hit);
    })).toBe(true);
    await page.screenshot({ path: `/tmp/stake-templates-bottom-${theme}-${width}.png`, fullPage: true });
    await page.getByTestId("stake-template-bragging").focus();
    await page.keyboard.press("Enter");
    await expect(title(page)).toHaveValue("Bragging rights week");
    await expect(page.getByTestId("button-stake-templates")).toBeFocused();
    await submit(page).scrollIntoViewIfNeeded();
    await expect(submit(page)).toBeVisible();
    await page.screenshot({ path: `/tmp/stake-review-${theme}-${width}.png`, fullPage: true });
    expect(state.posts).toEqual([]);
  });
}
