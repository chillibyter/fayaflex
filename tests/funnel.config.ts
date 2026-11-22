import { defineConfig } from "playwright/test";
export default defineConfig({
  testDir: "./e2e", testMatch: "funnel-report.spec.ts", workers: 1,
  timeout: 60000, reporter: "list", outputDir: "/tmp/funnel-tests",
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL, serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" } },
});
