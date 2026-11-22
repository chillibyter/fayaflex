import { test, expect } from "playwright/test";

test.beforeEach(async ({ page }) => { await page.goto("/pulse-reaction-preview.html"); });

test("optimistic switch is visible before resolution; duplicate clicks are locked; confirmed add/remove telemetry is exact", async ({ page }) => {
  const fixture = page.getByTestId("reaction-light-deferred");
  const strong = fixture.locator('[data-reaction="strong"]');
  const fire = fixture.locator('[data-reaction="fire"]');
  const clap = fixture.locator('[data-reaction="clap"]');
  await expect(strong).toHaveAttribute("aria-pressed", "true");
  await fire.click();
  await expect(fire).toHaveAttribute("aria-pressed", "true");
  await expect(fire).toHaveAccessibleName("Fire reaction, 10 people reacted, you reacted");
  await expect(strong).toHaveAccessibleName("Strong reaction, 13 people reacted, you have not reacted");
  await expect(fixture.getByRole("group")).toHaveAttribute("aria-busy", "true");
  await expect(fixture.getByTestId("confirmed-events")).toHaveText("[]");
  await clap.evaluate((element: HTMLButtonElement) => { element.click(); element.click(); });
  await expect(fixture.getByTestId("persistence-calls")).toHaveText("Persistence calls: 1");
  await expect(clap).toHaveAttribute("aria-pressed", "false");
  await fixture.getByRole("button", { name: "Clone props" }).click();
  await expect(fire).toHaveAttribute("aria-pressed", "true");
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.getByRole("group")).toHaveAttribute("aria-busy", "false");
  await expect(fixture.getByTestId("confirmed-events")).toHaveText(JSON.stringify([
    { event: "reaction_added", properties: { reaction: "fire", location: "team_feed" } },
  ]));
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 1");
  await fire.click();
  await expect(fire).toHaveAttribute("aria-pressed", "false");
  await expect(fire).toHaveAccessibleName("Fire reaction, 9 people reacted, you have not reacted");
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.getByRole("group")).toHaveAttribute("aria-busy", "false");
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 1");
  expect(JSON.parse(await fixture.getByTestId("confirmed-events").innerText())).toHaveLength(1);
  await clap.click();
  await expect(clap).toHaveAccessibleName("Clap reaction, 1 person reacted, you reacted");
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 2");
  expect(JSON.parse(await fixture.getByTestId("confirmed-events").innerText())).toEqual([
    { event: "reaction_added", properties: { reaction: "fire", location: "team_feed" } },
    { event: "reaction_added", properties: { reaction: "clap", location: "team_feed" } },
  ]);
});

test("rejected switch and removal roll back exact selection/counts and expose a safe error", async ({ page }) => {
  const fixture = page.getByTestId("reaction-dark-deferred");
  const strong = fixture.locator('[data-reaction="strong"]');
  const fire = fixture.locator('[data-reaction="fire"]');
  for (const target of [fire, strong]) {
    await target.click();
    await expect(fixture.getByRole("status").filter({ hasText: "Saving reaction…" })).toHaveText("Saving reaction…");
    await expect(fixture.getByRole("alert")).toHaveCount(0);
    await fixture.getByRole("button", { name: "Reject save", exact: true }).click();
    await expect(strong).toHaveAttribute("aria-pressed", "true");
    await expect(strong).toHaveAccessibleName("Strong reaction, 14 people reacted, you reacted");
    await expect(fire).toHaveAccessibleName("Fire reaction, 9 people reacted, you have not reacted");
    await expect(fixture.getByRole("alert")).toContainText("previous reaction was restored");
  }
  await expect(fixture.getByTestId("confirmed-events")).toHaveText("[]");
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 0");
});

test("new server props supersede pending rollback and keep the old write locked until settled", async ({ page }) => {
  const fixture = page.getByTestId("reaction-light-deferred");
  await fixture.locator('[data-reaction="fire"]').click();
  await fixture.getByRole("button", { name: "Replace server props" }).click();
  await expect(fixture.locator('[data-reaction="clap"]')).toHaveAccessibleName("Clap reaction, 2 people reacted, you reacted");
  await fixture.locator('[data-reaction="strong"]').evaluate((element: HTMLButtonElement) => element.click());
  await expect(fixture.getByTestId("persistence-calls")).toHaveText("Persistence calls: 1");
  await fixture.getByRole("button", { name: "Reject save", exact: true }).click();
  await expect(fixture.locator('[data-reaction="strong"]')).toHaveAccessibleName("Strong reaction, 31 people reacted, you have not reacted");
  await expect(fixture.getByRole("alert")).toHaveCount(0);
  await expect(fixture.getByTestId("confirmed-events")).toHaveText("[]");
});

test("identity changes isolate late confirmations and haptics; successful new identity persists", async ({ page }) => {
  const fixture = page.getByTestId("reaction-dark-deferred");
  await fixture.locator('[data-reaction="fire"]').click();
  await fixture.getByRole("button", { name: "Switch identity" }).click();
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.locator('[data-reaction="strong"]')).toHaveAccessibleName("Strong reaction, 1 person reacted, you have not reacted");
  await expect(fixture.getByTestId("confirmed-events")).toHaveText("[]");
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 0");
  await fixture.locator('[data-reaction="clap"]').click();
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.getByTestId("confirmed-events")).toHaveText(JSON.stringify([
    { event: "reaction_added", properties: { reaction: "clap", location: "home_feed" } },
  ]));
});

test("a confirmed cache update before promise resolution still emits exactly one addition", async ({ page }) => {
  const fixture = page.getByTestId("reaction-light-deferred");
  await fixture.locator('[data-reaction="fire"]').click();
  await fixture.getByRole("button", { name: "Publish saved switch" }).click();
  await expect(fixture.locator('[data-reaction="fire"]')).toHaveAccessibleName("Fire reaction, 10 people reacted, you reacted");
  await expect(fixture.getByTestId("confirmed-events")).toHaveText("[]");
  await fixture.getByRole("button", { name: "Resolve save", exact: true }).click();
  await expect(fixture.getByTestId("confirmed-events")).toHaveText(JSON.stringify([
    { event: "reaction_added", properties: { reaction: "fire", location: "team_feed" } },
  ]));
  await expect(fixture.getByTestId("haptic-calls")).toHaveText("Haptic calls: 1");
});

test("successful and failing async fixtures work with keyboard; haptic failure never rolls back", async ({ page }) => {
  const successful = page.getByTestId("reaction-light-successful");
  await successful.getByRole("button", { name: "Simulate haptic failure" }).click();
  const clap = successful.locator('[data-reaction="clap"]');
  await clap.focus();
  await page.keyboard.press("Enter");
  await expect(clap).toHaveAttribute("aria-pressed", "true");
  await expect(successful.getByRole("group")).toHaveAttribute("aria-busy", "true");
  await expect(successful.getByRole("group")).toHaveAttribute("aria-busy", "false");
  await expect(clap).toHaveAttribute("aria-pressed", "true");
  await expect(successful.getByRole("alert")).toHaveCount(0);
  await expect(successful.getByTestId("haptic-calls")).toHaveText("Haptic calls: 1");
  const failure = page.getByTestId("reaction-dark-failure");
  const fire = failure.locator('[data-reaction="fire"]');
  await fire.focus();
  await page.keyboard.press("Space");
  await expect(fire).toHaveAttribute("aria-pressed", "true");
  await expect(failure.getByRole("alert")).toBeVisible();
  await expect(fire).toHaveAttribute("aria-pressed", "false");
  await expect(failure.getByTestId("confirmed-events")).toHaveText("[]");
});

test("both themes fit mobile and preserve source styles with reduced motion", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const theme of ["light", "dark"]) {
    const button = page.getByTestId(`reaction-${theme}-successful`).locator('[data-reaction="strong"]');
    await expect(button).toHaveCSS("transition-duration", "0s");
    await expect(button).toHaveCSS("color", "rgb(255, 255, 255)");
    await button.focus();
    await expect(button).toBeFocused();
    await expect(button.locator('[aria-hidden="true"]').first()).toHaveText("💪");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
