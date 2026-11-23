import { defineConfig } from "playwright/test";
export default defineConfig({
  testDir: "./e2e", testMatch: "december-rules.spec.ts", workers: 1,
  timeout: 60000, reporter: "list", outputDir: "/tmp/december-browser-tests",
  use: { baseURL: process.env.PLAYWRIGHT_BASE_URL, serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" } },
});
