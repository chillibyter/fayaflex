import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: "../..",
  testMatch: ["**/tests/instrumentation/production.spec.ts"],
  grep: /production transport|creation telemetry|password signup records|logging positive manual activity|a failed activity save|list to individual entry has|entry failure stays|untouched prefill uses|failed sharing keeps|event and human reactions/,
  workers: 1,
  timeout: 60_000,
  reporter: "list",
  outputDir: "/tmp/pulse-production-results",
  webServer: {
    command: "node serve-production.mjs",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
  },
  use: {
    baseURL: "http://127.0.0.1:4173",
    serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" },
  },
});
