import { test, expect, type Page, type TestInfo } from "playwright/test";
import axe from "axe-core";
import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);

// Audit mode deliberately records findings rather than asserting zero violations.
// A passing scenario means the UI was exercised and scanned, NOT WCAG compliance.
// All journey suites below intercept their own APIs. No real user or writes.
const directory = "/tmp/pulse-accessibility-audit";
let sequence = 0;

async function scan(page: Page, info: TestInfo, stage: string) {
  if (page.isClosed() || !page.url().startsWith("http")) return;
  await page.evaluate(axe.source);
  const result = await page.evaluate(async () => {
    const engine = (window as any).axe;
    const results = await engine.run(document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
    });
    return {
      url: location.pathname + location.search,
      theme: document.documentElement.dataset.theme,
      width: innerWidth,
      headings: [...document.querySelectorAll("h1,h2,[role=dialog]")].map(e => e.textContent?.slice(0, 120)),
      violations: results.violations, incomplete: results.incomplete,
      passes: results.passes.map((r: any) => r.id), version: results.testEngine.version,
    };
  });
  await mkdir(directory, { recursive: true });
  const key = createHash("sha256").update(info.titlePath.join(" / ")).digest("hex").slice(0, 12);
  await writeFile(`${directory}/${key}-${++sequence}.json`,
    JSON.stringify({ test: info.titlePath, stage, ...result }, null, 2));
  if (process.env.PULSE_AUDIT_CONTROL_NAMES === "1") {
    expect(result.violations.filter((rule: { id: string }) =>
      ["button-name", "link-name"].includes(rule.id)),
    "Icon controls and links must have accessible names").toEqual([]);
  }
  if (process.env.PULSE_AUDIT_STRUCTURE === "1") {
    expect(result.violations.filter((rule: { id: string }) =>
      ["aria-prohibited-attr", "label-content-name-mismatch", "heading-order",
        "landmark-main-is-top-level", "landmark-no-duplicate-main",
        "landmark-unique", "page-has-heading-one"].includes(rule.id)),
    "Page headings, landmarks and team labels must have valid structure").toEqual([]);
  }
}

test.beforeEach(async ({ page }, info) => {
  // Old journey fixtures predate the activation overlay. Defer only that
  // unrelated overlay for their known synthetic user; do not change app auth.
  await page.addInitScript(() => {
    localStorage.setItem("fayaflex_activation_deferred_journey-challenge-member", "true");
    // The Replit development banner is not shipped product UI. On the proxied
    // preview it covers the toast dismiss control. Keep it in axe evidence,
    // but prevent that development-only overlay intercepting interaction checks.
    const style = document.createElement("style");
    style.textContent = "#replit-dev-banner, #replit-dev-banner * { pointer-events: none !important; }";
    const attach = () => document.documentElement.append(style);
    if (document.documentElement) attach();
    else document.addEventListener("DOMContentLoaded", attach, { once: true });
  });
  // Reuse visual checkpoints as audit checkpoints, without taking duplicate
  // screenshots. Pixel capture can wait for remote fonts and outlive a toast.
  // Existing suites do not inspect the returned image; their assertions still run.
  page.screenshot = (async () => {
    await scan(page, info, "before-existing-visual-check");
    return Buffer.alloc(0);
  }) as Page["screenshot"];
});

test.afterEach(async ({ page }, info) => {
  if (info.status !== "passed") return;
  // Repeat each terminal UI state in both themes without reloading user state.
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.documentElement.style.colorScheme = theme;
    }, theme);
    await scan(page, info, `terminal-${theme}`);
  }
});

for (const component of ["button", "chip", "avatar", "rank", "stat", "intensity", "team-event", "reaction"]) {
  test(`component inventory ${component}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/pulse-${component}-preview.html`);
    await expect(page.locator("body")).not.toBeEmpty();
    await page.evaluate(() => document.fonts.ready);
  });
}

// Scope imports so their beforeEach fixtures cannot affect other suites.
test.describe("activation surfaces", () => { require("../e2e/activation.spec"); });
test.describe("team contributions", () => { require("../e2e/contribution-pair.spec"); });
test.describe("challenge journeys", () => { require("../e2e/journey-challenge.spec"); });
test.describe("home hero", () => { require("../e2e/home-challenge-hero.spec"); });
test.describe("workout composer", () => { require("../e2e/workout-composer.spec"); });
test.describe("activity streak", () => { require("../e2e/activity-streak.spec"); });
test.describe("sync status", () => { require("../e2e/sync-status-chip.spec"); });
test.describe("sync celebration", () => { require("../../client/src/tests/sync-celebration.spec"); });
test.describe("stake templates", () => { require("../../client/src/tests/e2e/stake-templates.spec"); });
test.describe("final results", () => { require("../../client/src/__tests__/challenge-result.test"); });
test.describe("notification variants", () => { require("../e2e/notification-variants.spec"); });
test.describe("mixed team feed", () => { require("../e2e/team-feed.spec"); });
