import { test, expect } from "playwright/test";
import { buildEngagementNotification } from "../../server/engagementTemplates";

test("notification variants render in both themes and open the relevant team", async ({ page }) => {
  const variants = new Map<string, ReturnType<typeof buildEngagementNotification>>();
  for (let i = 0; i < 100; i++) {
    for (const payload of [
      buildEngagementNotification({ type: "teammateActivity", teamId: "test-team", teamName: "Morning Crew", key: `team:${i}` }),
      buildEngagementNotification({ type: "closeRank", challengeId: "test-challenge", challengeName: "November Challenge",
        gap: 150, rank: 2, key: `gap:${i}` }),
      buildEngagementNotification({ type: "challengeDeadline", challengeId: "test-challenge", challengeName: "November Challenge",
        minutes: 119, key: `deadline:${i}` }),
    ]) variants.set(payload.data.templateId, payload);
  }
  const items = [...variants].map(([id, payload]) => ({
    id, type: payload.type, title: payload.title, body: payload.body, link: payload.url,
    data: payload.data, isRead: false, createdAt: new Date().toISOString(),
  }));
  const user = { id: "notification-preview", username: "preview", firstName: "Alex", townId: "test-town" };
  await page.addInitScript(id => {
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
  }, user.id);
  await page.route("**/api/**", route => {
    const path = new URL(route.request().url()).pathname;
    const reply = (body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/user") return reply(user);
    if (path === "/api/app-notifications") return reply(items);
    if (path === "/api/app-notifications/unread-count") return reply({ count: items.length });
    if (path === "/api/activation/progress") return reply({
      healthConnected: true, teamJoined: true, hasMeaningfulActivity: true, activeTeammates: 2,
    });
    if (path.endsWith("/read")) return reply({ ok: true });
    if (path === "/api/teams/test-team") return reply({ id: "test-team", name: "Morning Crew", members: [] });
    return reply([]);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"]) {
    await page.addInitScript(value => localStorage.setItem("fayaflex_theme", value), theme);
    await page.goto("/notifications");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    for (const item of items) {
      await expect(page.getByTestId(`text-title-${item.id}`)).toHaveText(item.title);
      await expect(page.getByTestId(`text-body-${item.id}`)).toHaveText(item.body);
    }
    expect(items).toHaveLength(10);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/tmp/notification-variants-${theme}.png`, fullPage: true });
  }
  const teamItem = items.find(item => item.type === "teammateActivity")!;
  await page.getByTestId(`button-open-${teamItem.id}`).click();
  await expect(page).toHaveURL(/\/teams\/test-team$/);
});
