import { expect, test } from "playwright/test";

for (const owner of [true, false]) {
  test(owner ? "owner audits the twentieth entrant and can finalize" : "participant sees eligibility but no audit controls", async ({ page }) => {
    const id = "146c2824-b499-4d5c-bcb0-dde9a6d785db";
    const effectiveAt = "2026-10-02T12:00:00.000Z";
    let approved = false;
    let finalized = false;
    const challenge = () => ({
      id, title: "October 14-Day Challenge", description: "", startDate: "2026-10-01", endDate: "2026-10-14",
      registrationCutoffDate: "2026-10-07", timezone: "Africa/Johannesburg",
      teamPrizeCents: 10000, individualPrizeCents: 10000,
      status: finalized ? "finalized" : "published", phase: finalized ? "finalized" : "ended",
      createdBy: "owner", createdAt: effectiveAt, finalizedAt: finalized ? effectiveAt : null,
    });
    await page.addInitScript(() => {
      localStorage.setItem("fayaflex_onboarding_seen_prize-test", "true");
      localStorage.setItem("fayaflex_profile_gate_complete_prize-test", "true");
    });
    await page.route("**/api/**", async route => {
      const path = new URL(route.request().url()).pathname;
      let body: unknown = [];
      if (path === "/api/auth/user") body = { id: "prize-test", username: "prize-test", firstName: "Test", townId: "town" };
      if (path === "/api/activities") body = [{ id: "existing", date: "2026-10-02", calories: 100 }];
      if (path === "/api/global-challenges") body = { challenges: [challenge()], canManage: owner, currentUserId: "prize-test" };
      if (path === `/api/global-challenges/${id}/activity-review`) {
        expect(route.request().postDataJSON()).toEqual({ activityId: "manual-one", effectiveAt, approved: !approved });
        approved = !approved;
        body = {};
      }
      if (path === `/api/global-challenges/${id}/finalize`) {
        expect(approved).toBe(true);
        finalized = true;
        body = {};
      }
      if (path === `/api/global-challenges/${id}`) body = {
        challenge: challenge(), entry: null, individuals: [], teams: [], entriesCount: 20, rules: [],
        prizeEligibility: { requiredMembers: 20, qualifyingMembers: approved ? 20 : 19, eligible: approved },
        manualReviews: owner && !finalized ? [{ activityId: "manual-one", effectiveAt, userId: "entrant", userName: "Manual Entrant", date: "2026-10-02", calories: 100, source: "manual", attachmentUrl: null, approved }] : undefined,
      };
      await route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.goto(`/global-challenges/${id}`);
    await expect(page.getByText("19 / 20 qualifying active members")).toBeVisible();
    if (!owner) {
      await expect(page.getByText("Owner controls")).toBeHidden();
      await expect(page.getByRole("button", { name: "Normal view", exact: true })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Approve after audit" })).toBeHidden();
      return;
    }
    await page.getByRole("button", { name: "Normal view", exact: true }).click();
    await expect(page.getByText("19 / 20 qualifying active members")).toBeVisible();
    await expect(page.getByText("Owner controls")).toBeHidden();
    await expect(page.getByRole("button", { name: "Approve after audit" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Finalize results", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Owner view", exact: true }).click();
    await expect(page.getByRole("button", { name: "Finalize results", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Approve after audit" }).click();
    await expect(page.getByText("20 / 20 qualifying active members")).toBeVisible();
    await expect(page.getByRole("button", { name: "Finalize results", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: "Revoke approval" }).click();
    await expect(page.getByText("19 / 20 qualifying active members")).toBeVisible();
    await expect(page.getByRole("button", { name: "Finalize results", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Approve after audit" }).click();
    await expect(page.getByText("20 / 20 qualifying active members")).toBeVisible();
    await page.getByRole("button", { name: "Finalize results", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Finalize results" }).click();
    await expect(page.getByText("This eligibility count was locked")).toBeVisible();
    await expect(page.getByRole("button", { name: "Revoke approval" })).toBeHidden();
  });
}