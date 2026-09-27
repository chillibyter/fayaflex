import { chromium } from "playwright";
import jwt from "jsonwebtoken";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";

const base = "http://127.0.0.1:5000";
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
const id = randomUUID();
const tag = id.slice(0, 8);
const title = `UI verification ${tag}`;
let browser;
let inserted = false;
try {
  await db.connect();
  await db.query(
    "INSERT INTO users (id, username, email, first_name, town_id, is_platform_owner) VALUES ($1, $2, $3, 'UI Test', 'test-town', true)",
    [id, `ui_owner_${tag}`, `ui_owner_${tag}@example.invalid`],
  );
  inserted = true;
  const token = jwt.sign({ userId: id }, process.env.SESSION_SECRET, { expiresIn: "10m" });
  const serverAuth = await fetch(`${base}/api/auth/user`, { headers: { Authorization: `Bearer ${token}` } });
  console.log("Node fetch /api/auth/user status:", serverAuth.status);
  if (serverAuth.status !== 200) throw new Error("Node bearer auth failed; running server and shell may not share signing secret/database");
  browser = await chromium.launch({ executablePath: "/repl/tools/bin/chromium", headless: true, args: ["--no-sandbox"] });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // The running dev bundle initializes a token but sends auth/user without it.
  // Add bearer headers in the test harness only to exercise owner UI with the real backend.
  await context.route("**/api/**", route => route.continue({
    headers: { ...route.request().headers(), authorization: `Bearer ${token}` },
  }));
  await context.addInitScript(({ token, id }) => {
    localStorage.setItem("ufc_auth_token", token);
    localStorage.setItem(`fayaflex_onboarding_seen_${id}`, "true");
    localStorage.setItem(`fayaflex_profile_gate_complete_${id}`, "true");
    localStorage.setItem(`fayaflex_activation_deferred_${id}`, "true");
    window.__authFetches = [];
    window.__timeline = [];
    const originalLog = console.log;
    console.log = function(...args) {
      if (String(args[0]).includes("[Auth] Token initialized")) window.__timeline.push("initialized:" + String(args[1]));
      return originalLog.apply(this, args);
    };
    const originalFetch = window.fetch;
    window.fetch = function(input, options) {
      if (String(input).includes("/api/auth/user")) {
        const hasHeader = Boolean(options?.headers?.Authorization || options?.headers?.authorization);
        window.__authFetches.push({ url: String(input), headersPresent: hasHeader });
        window.__timeline.push(`fetch:${hasHeader}`);
      }
      return originalFetch.apply(this, arguments);
    };
  }, { token, id });
  const page = await context.newPage();
  const authRequests = [];
  const authResponses = [];
  const authMessages = [];
  page.on("request", request => {
    if (request.url().endsWith("/api/auth/user")) authRequests.push(Boolean(request.headers().authorization));
  });
  page.on("response", response => {
    if (response.url().endsWith("/api/auth/user")) authResponses.push(response.status());
  });
  page.on("console", message => {
    if (message.text().includes("[Auth] Token initialized")) authMessages.push(message.text());
  });
  await page.goto(`${base}/global-challenges`, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  const browserAuth = await page.evaluate(async token => {
    const [plain, bearer] = await Promise.all([
      fetch("/api/auth/user"),
      fetch("/api/auth/user", { headers: { Authorization: `Bearer ${token}` } }),
    ]);
    return { plain: plain.status, bearer: bearer.status };
  }, token);
  console.log("Browser fetch auth statuses:", browserAuth);
  console.log("App /api/auth/user auth header present:", authRequests, "statuses:", authResponses);
  console.log("Observed fetch inputs:", await page.evaluate(() => window.__authFetches));
  console.log("Timeline/module token:", await page.evaluate(async () => ({ timeline: window.__timeline, moduleToken: Boolean((await import("/src/lib/queryClient.ts")).getAuthToken()) })));
  console.log("Init messages:", authMessages, "localStorage has token:", await page.evaluate(() => Boolean(localStorage.getItem("ufc_auth_token"))));
  console.log("Page URL:", new URL(page.url()).pathname, "Create buttons:", await page.getByRole("button", { name: /create/i }).count(), "body:", (await page.locator("body").innerText()).slice(0, 350));
  if (browserAuth.bearer !== 200) throw new Error("Browser bearer auth failed despite successful Node fetch");
  const create = page.getByRole("button", { name: "Create", exact: true });
  await create.waitFor({ timeout: 12000 });
  await create.click();
  await page.getByRole("dialog", { name: "Create global challenge" }).waitFor();
  const dialog = page.getByRole("dialog");
  console.log("Dialog dimensions:", await dialog.boundingBox());
  await page.locator("#gc-title").fill(title);
  await page.locator("#gc-description").fill("Disposable owner UI verification");
  await page.locator("#gc-start").fill("2026-10-01");
  await page.locator("#gc-end").fill("2026-10-14");
  await page.locator("#gc-team-prize").fill("100.50");
  await page.locator("#gc-individual-prize").fill("25.25");
  await page.getByRole("button", { name: "Save challenge" }).click();
  await page.waitForURL(/\/global-challenges\/[^/]+$/, { timeout: 15000 });
  const challengeId = new URL(page.url()).pathname.split("/").pop();
  const persisted = await db.query("SELECT title, team_prize_cents, individual_prize_cents, status FROM global_challenges WHERE id=$1 AND created_by=$2", [challengeId, id]);
  console.log("Redirected:", Boolean(challengeId), "Persisted:", persisted.rows[0]);
  if (persisted.rows[0]?.title !== title || persisted.rows[0]?.team_prize_cents !== 10050 || persisted.rows[0]?.individual_prize_cents !== 2525) throw new Error("Challenge form values were not persisted");
  await page.getByText(title).first().waitFor({ timeout: 15000 });
  await mkdir("screenshots", { recursive: true });
  await page.screenshot({ path: "screenshots/global-challenge-mobile.png", fullPage: true });
  console.log("Mobile screenshot saved; viewport width:", await page.evaluate(() => document.documentElement.scrollWidth));
  await page.reload();
  await page.getByText(title).first().waitFor({ timeout: 15000 });
  console.log("Challenge detail survived reload.");
} catch (error) {
  console.error("Verification failed:", error.message);
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (inserted) {
    await db.query("DELETE FROM global_challenges WHERE created_by=$1", [id]);
    await db.query("DELETE FROM activities WHERE user_id=$1", [id]);
    await db.query("DELETE FROM users WHERE id=$1", [id]);
    console.log("Disposed test user, challenges, and activities.");
  }
  await db.end();
}