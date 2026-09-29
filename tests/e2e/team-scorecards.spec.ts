import { expect, test, type Page } from "playwright/test";

const teams = [
  {
    id: "summit-test", name: "Summit Striders", ownerId: "scorecard-user", inviteCode: "SUMMIT-REAL-API",
    memberCount: 6, totalCalories: 123456, totalSteps: 2456789, totalWorkouts: 42, rank: 1,
    memberAvatars: [
      { id: "one", firstName: "Alex" }, { id: "two", firstName: "Morgan" },
      { id: "three", firstName: "Sam" }, { id: "four", firstName: "Pat" },
    ],
    lastMessage: { id: "message-one", content: "See you at the finish line!", createdAt: "2026-01-01T12:00:00.000Z", userFirstName: "Alex" },
  },
  {
    id: "long-name-test", name: "The Extraordinarily Long Community Running and Fitness Team Name", ownerId: "other-user", inviteCode: "LONG-REAL-API",
    memberCount: 1, totalCalories: 98765, totalSteps: 1000001, totalWorkouts: 0, rank: 2,
    memberAvatars: [{ id: "five", firstName: "Jo" }], lastMessage: null,
  },
];

async function mockTeamsApi(page: Page) {
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_scorecard-user", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_scorecard-user", "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const body = path === "/api/auth/user"
      ? { id: "scorecard-user", username: "scorecard-user", firstName: "Alex", townId: "town" }
      : path === "/api/teams" ? teams : [];
    await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
  });
}

for (const width of [390, 360]) {
  test(`scorecards and real invite dialog at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await mockTeamsApi(page);
    await page.goto("/teams");
    const first = page.getByTestId("card-team-summit-test");
    const second = page.getByTestId("card-team-long-name-test");
    await expect(first).toBeVisible();
    await expect(second).toBeVisible();
    await expect(first.getByTestId("text-team-name")).toHaveText("Summit Striders");
    await expect(first.getByLabel("Rank 1")).toContainText("#1");
    await expect(first).toContainText("6/20 members");
    await expect(first).toContainText("+2");
    await expect(first.getByTestId("text-team-calories")).toHaveText("123,456");
    await expect(first.getByTestId("text-team-steps")).toHaveText("2,456,789");
    await expect(first.getByTestId("text-team-workouts")).toHaveText("42");
    await expect(first.getByTestId("indicator-unread-team-summit-test")).toBeVisible();
    await expect(first.getByTestId("text-team-last-message-summit-test")).toContainText("Alex: See you at the finish line!");
    await expect(second.getByTestId("text-team-last-message-long-name-test")).toHaveText("No messages yet — open chat");
    await expect(second.getByTestId("indicator-unread-team-long-name-test")).toHaveCount(0);
    await expect(second.getByTestId("text-team-calories")).toHaveText("98,765");
    await expect(second.getByTestId("text-team-steps")).toHaveText("1,000,001");
    await expect(second.getByTestId("text-team-workouts")).toHaveText("0");
    for (const card of [first, second]) {
      const box = await card.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await second.getByTestId("button-invite-members").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(`Invite to ${teams[1].name}`);
    await expect(dialog.getByTestId("text-invite-link")).toHaveValue("https://fayaflex.com/join/LONG-REAL-API");
    await expect(dialog.getByTestId("qr-invite").locator("svg")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(dialog).toBeHidden();
    await first.getByTestId("button-invite-members").click();
    await expect(dialog.getByTestId("text-invite-link")).toHaveValue("https://fayaflex.com/join/SUMMIT-REAL-API");
    await expect(dialog.getByTestId("qr-invite").locator("svg")).toBeVisible();
    await dialog.getByRole("button", { name: "Close", exact: true }).first().click();

    await second.getByTestId("link-team-chat-long-name-test").click();
    await expect(page).toHaveURL(/\/teams\/long-name-test#chat$/);
  });
}

test("scorecard team and Victory Wall links retain their destinations", async ({ page }) => {
  await mockTeamsApi(page);
  await page.goto("/teams");
  const first = page.getByTestId("card-team-summit-test");
  await expect(first.locator("a.performance-board")).toHaveAttribute("href", "/teams/summit-test");
  await expect(first.getByTestId("link-team-chat-summit-test")).toHaveAttribute("href", "/teams/summit-test#chat");
  await expect(first.getByTestId("button-victory-wall")).toHaveAttribute("href", "/teams/summit-test/victory-wall");
  await first.locator("a.performance-board").click();
  await expect(page).toHaveURL(/\/teams\/summit-test$/);
});