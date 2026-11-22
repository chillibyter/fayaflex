import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "stake-templates.spec.ts",
  outputDir: "/tmp/stake-templates-results",
  workers: 1,
  reporter: "list",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || "http://127.0.0.1:5000",
    serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" },
    screenshot: "only-on-failure",
  },
});
