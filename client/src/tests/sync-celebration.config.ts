import { defineConfig } from "playwright/test";

// Deliberately no webServer command: use the running workflow, never restart it.
export default defineConfig({
  testDir: ".",
  testMatch: "sync-celebration.spec.ts",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  outputDir: "/tmp/sync-celebration-results",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5000",
    serviceWorkers: "block",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : undefined,
  },
});
