import { test, expect } from "playwright/test";
import { DECEMBER_CHALLENGE_ID } from "../../shared/decemberChallenge";

const challenge = {
  id: "share-test", title: "FAYAFLEX SUMMER CHALLENGE", description: "Move together.",
  startDate: "2026-12-15", endDate: "2027-01-02", registrationCutoffDate: null,
  timezone: "Africa/Johannesburg", teamPrizeCents: 200000, individualPrizeCents: 100000,
  status: "published", phase: "upcoming", createdBy: "owner",
  createdAt: "2026-11-24T12:00:00Z", finalizedAt: null,
};

test("members can share a published challenge to social media", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.addInitScript(() => {
    (window as any).__opened = [];
    window.open = ((url: string) => { (window as any).__opened.push(url); return null; }) as typeof window.open;
    for (const key of ["onboarding_seen", "profile_gate_complete", "activation_deferred"])
      localStorage.setItem(`fayaflex_${key}_member`, "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const send = (body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/user") return send({ id: "member", username: "Member", firstName: "Member", townId: "test" });
    if (path === "/api/global-challenges") return send({ challenges: [challenge], canManage: false, currentUserId: "member" });
    if (path === `/api/global-challenges/${challenge.id}`) return send({
      challenge, entry: null, entriesCount: 3, individuals: [], teams: [], rules: [],
    });
    if (path.includes("unread-count")) return send({ count: 0 });
    return send([]);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/global-challenges/${challenge.id}`);
  const card = page.getByTestId("card-share-challenge");
  await expect(card).toBeVisible();
  await card.getByTestId("button-share-challenge-whatsapp").click();
  await card.getByTestId("button-share-challenge-facebook").click();
  const opened: string[] = await page.evaluate(() => (window as any).__opened);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(decodeURIComponent(opened[0])).toContain("FAYAFLEX SUMMER CHALLENGE");
  expect(decodeURIComponent(opened[0])).toContain("https://fayaflex.com/share/challenge/share-test");
  expect(decodeURIComponent(opened[0])).toContain("https://fayaflex.com/download");
  expect(decodeURIComponent(opened[1])).toContain("https://fayaflex.com/share/challenge/share-test");
  await card.getByTestId("button-share-challenge-copy").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("https://fayaflex.com/share/challenge/share-test");
  expect(copied).toContain("https://fayaflex.com/download");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `generated-artifacts/challenge-share-${theme}.png` });
  }
});

test("the Summer Challenge shares the promo video file", async ({ page }) => {
  const summer = { ...challenge, id: DECEMBER_CHALLENGE_ID };
  await page.addInitScript(() => {
    (window as any).__shared = [];
    navigator.canShare = (data?: ShareData) => !!data?.files?.length;
    navigator.share = async (data?: ShareData) => {
      (window as any).__shared.push({ files: data?.files?.map(f => ({ name: f.name, type: f.type, size: f.size })), text: data?.text });
    };
    for (const key of ["onboarding_seen", "profile_gate_complete", "activation_deferred"])
      localStorage.setItem(`fayaflex_${key}_member`, "true");
  });
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    const send = (body: unknown) => route.fulfill({ contentType: "application/json", body: JSON.stringify(body) });
    if (path === "/api/auth/user") return send({ id: "member", username: "Member", firstName: "Member", townId: "test" });
    if (path === "/api/global-challenges") return send({ challenges: [summer], canManage: false, currentUserId: "member" });
    if (path === `/api/global-challenges/${summer.id}`) return send({
      challenge: summer, entry: null, entriesCount: 3, individuals: [], teams: [], rules: [],
    });
    if (path.includes("unread-count")) return send({ count: 0 });
    return send([]);
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/global-challenges/${summer.id}`);
  const card = page.getByTestId("card-share-challenge");
  await expect(card.getByTestId("video-share-challenge")).toBeAttached();
  const button = card.getByTestId("button-share-challenge-video");
  await expect(button).toHaveText(/Share video/, { timeout: 20000 });
  await button.click();
  const shared = await page.evaluate(() => (window as any).__shared);
  expect(shared[0].files).toEqual([{ name: "FayaFlex-Summer-Challenge.mp4", type: "video/mp4", size: 5105613 }]);
  expect(shared[0].text).toContain("https://fayaflex.com/download");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }, theme);
    await card.scrollIntoViewIfNeeded();
    await page.waitForTimeout(400);
    await page.screenshot({ path: `generated-artifacts/challenge-video-share-${theme}.png` });
  }
});
