import { defineConfig } from "playwright/test";

// Reuse the running workflow; no webServer, packages, or production fixture route.
export default defineConfig({
  testDir: ".",
  testMatch: "challenge-hero.spec.ts",
  fullyParallel: false,
  retries: 0,
  reporter: "list",
  outputDir: "/tmp/challenge-hero-results",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5000",
    serviceWorkers: "block",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ?? "/repl/tools/bin/chromium" },
  },
});
