import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "../..",
  testMatch: ["**/tests/e2e/journey-challenge.spec.ts", "**/tests/e2e/stake-templates.spec.ts",
    "**/tests/e2e/activation.spec.ts", "**/tests/e2e/pulse-reaction.spec.ts",
    "**/tests/e2e/workout-composer.spec.ts"],
  grep: /creation telemetry|password signup records|logging positive manual activity|a failed activity save|optimistic switch is visible|rejected switch and removal|a confirmed cache update|list to individual entry has|entry failure stays|untouched prefill uses|failed sharing keeps/,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  outputDir: "/tmp/pulse-event-coverage",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" },
  },
});
