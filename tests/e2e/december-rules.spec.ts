import { test, expect } from "playwright/test";
import { DECEMBER_CHALLENGE_ID, DECEMBER_RULES } from "../../shared/decemberChallenge";

test("December rules and explicit verification confirmation work in both themes", async ({ page }) => {
  const challenge = {
    id: DECEMBER_CHALLENGE_ID, title: "FAYAFLEX FESTIVE FINISH", description: "December challenge",
    startDate: "2026-12-15", endDate: "2027-01-02", registrationCutoffDate: null,
    timezone: "Africa/Johannesburg", teamPrizeCents: 200000, individualPrizeCents: 100000,
    status: "published", phase: "ended", createdBy: "december-owner",
    createdAt: "2026-11-24T12:00:00Z", finalizedAt: null,
  };
  const submitted: unknown[] = [];
  await page.addInitScript(() => {
    for (const key of ["onboarding_seen", "profile_gate_complete", "activation_deferred"])
      localStorage.setItem(`fayaflex_${key}_december-owner`, "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const send = (body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/user") return send({ id: "december-owner", username: "Owner", firstName: "Owner", townId: "test" });
    if (path === "/api/global-challenges") return send({ challenges: [challenge], canManage: true, currentUserId: "december-owner" });
    if (path.endsWith("/finalize")) {
      submitted.push(route.request().postDataJSON());
      return send({ challenge });
    }
    if (path === `/api/global-challenges/${challenge.id}`) return send({
      challenge, entry: null, entriesCount: 0, individuals: [], teams: [], rules: DECEMBER_RULES,
    });
    if (path.includes("unread-count")) return send({ count: 0 });
    return send([]);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const theme of ["light", "dark"]) {
    await page.goto(`/global-challenges/${challenge.id}`);
    await page.addStyleTag({ content: "#replit-dev-banner, #replit-dev-banner * {pointer-events:none!important}" });
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await expect(page.getByText(DECEMBER_RULES[4], { exact: true })).toBeAttached();
    await page.getByRole("button", { name: "Finalize results", exact: true }).click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("checked the winning totals against supported health-source records");
    await expect(dialog).toContainText("two-person team minimum");
    await page.waitForTimeout(400); // Let dialog/theme transitions settle for visual review.
    await page.screenshot({ path: `/tmp/december-confirm-${theme}.png` });
    await dialog.getByRole("button", { name: "Finalize results", exact: true }).click();
    await expect(dialog).not.toBeVisible();
  }
  expect(submitted).toEqual([{ healthSourcesVerified: true }, { healthSourcesVerified: true }]);
});
