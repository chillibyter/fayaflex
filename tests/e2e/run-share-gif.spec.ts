import { test, expect, type Page } from "playwright/test";
import fs from "node:fs";
import { encodePolyline } from "../../shared/polyline";

const user = { id: "run-share", username: "run-share", firstName: "Runner", townId: "town" };
// A loop of roughly 1 km so the route fits comfortably in the card.
const route = encodePolyline(Array.from({ length: 40 }, (_, i) => {
  const t = (i / 39) * Math.PI * 1.6;
  return { lat: -26.1 + Math.sin(t) * 0.003, lng: 28.05 + Math.cos(t) * 0.004 + i * 0.00005 };
}));

function post(id: string, type: string) {
  return {
    id, userId: user.id, user, content: `Completed a ${type} workout\n32 min • 5.20 km • 410 cal • 6:09 min/km`,
    routePolyline: route, routePrivacy: "exact", createdAt: new Date().toISOString(),
    likeCount: 0, commentCount: 0, likedByMe: false,
  };
}

async function setup(page: Page, rows: unknown[]) {
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_onboarding_seen_run-share", "true");
    localStorage.setItem("fayaflex_profile_gate_complete_run-share", "true");
    localStorage.setItem("fayaflex_activation_deferred_run-share", "true");
    const shared: unknown[] = [];
    (window as any).__shared = shared;
    const events: unknown[] = [];
    (window as any).__events = events;
    (window as any).umami = { track: (name: string, data: unknown) => { events.push({ name, data }); } };
    (navigator as any).canShare = () => true;
    (navigator as any).share = async (data: { text: string; files?: File[] }) => {
      const file = data.files?.[0];
      const bytes = file ? new Uint8Array(await file.arrayBuffer()) : new Uint8Array();
      let binary = "";
      bytes.forEach(b => { binary += String.fromCharCode(b); });
      shared.push({ text: data.text, name: file?.name, type: file?.type, size: bytes.length, base64: btoa(binary) });
    };
  });
  await page.route("**/api/**", async r => {
    const path = new URL(r.request().url()).pathname;
    let body: unknown = [];
    if (path === "/api/auth/user") body = user;
    if (path === "/api/feed/top-burner-today") body = { userId: null, calories: 0 };
    if (path === "/api/feed") body = [];
    if (path === "/api/team-feed") body = {
      items: (rows as any[]).map(row => ({ type: "post", id: row.id, occurredAt: row.createdAt, post: row,
        reactions: { counts: { strong: 0, fire: 0, clap: 0 }, selection: null } })),
      nextCursor: null,
    };
    if (path === "/api/activation/progress") body = { hasMeaningfulActivity: true, healthConnected: true, teamJoined: true, activeTeammates: 2 };
    if (path === "/api/app-notifications/unread-count") body = { count: 0 };
    if (path === "/api/garmin/status") body = { enabled: false };
    if (path === "/api/workout-share-candidates") body = { candidate: null };
    await r.fulfill({ json: body });
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/feed");
}

async function share(page: Page, id: string) {
  await page.getByTestId(`button-share-workout-${id}`).click();
  await page.getByTestId(`button-share-workout-image-${id}`).click();
  await expect.poll(() => page.evaluate(() => (window as any).__shared.length), { timeout: 30_000 }).toBe(1);
  return page.evaluate(() => (window as any).__shared[0]);
}

test("run cards share an animated GIF with the download link", async ({ page }) => {
  await setup(page, [post("run-1", "running")]);
  await expect(page.locator(".fayaflex-route-arrow")).toHaveCount(1);
  const shared = await share(page, "run-1");
  expect(shared.type).toBe("image/gif");
  const events = await page.evaluate(() => (window as any).__events);
  expect(events).toContainEqual({ name: "workout_shared", data: { channel: "share_sheet", format: "gif", workout: "run_with_map" } });
  expect(shared.name).toBe("fayaflex-run.gif");
  expect(shared.text).toContain("https://fayaflex.com/download");
  const bytes = Buffer.from(shared.base64, "base64");
  expect(bytes.subarray(0, 6).toString()).toBe("GIF89a");
  // Graphic control extensions: one per frame (40 frames of the arrow running).
  let frames = 0;
  for (let i = 0; i < bytes.length - 1; i++) if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9) frames++;
  expect(frames).toBeGreaterThanOrEqual(40);
  expect(bytes.length).toBeLessThan(8 * 1024 * 1024);
  fs.mkdirSync("test-results", { recursive: true });
  fs.writeFileSync("test-results/run-share.gif", bytes);
  // The live card is left exactly as it was.
  await expect(page.getByTestId("workout-metrics-overlay")).not.toHaveAttribute("style", /visibility/);
});

test("walks keep sharing a still image", async ({ page }) => {
  await setup(page, [post("walk-1", "walking")]);
  const shared = await share(page, "walk-1");
  expect(shared.type).toBe("image/png");
});
