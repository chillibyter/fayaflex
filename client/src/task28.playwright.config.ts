import { defineConfig } from "playwright/test";
import existing from "../../playwright.config";

const regression = process.env.TASK28_REGRESSION === "1";
const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:5000";
// Run against the already-running app; never starts a workflow or a server.
export default defineConfig({
  ...existing,
  testDir: regression ? "../../tests/e2e" : "./__tests__",
  testMatch: regression ? ["journey-challenge.spec.ts", "challenge-contribution.spec.ts"] : "challenge-result.test.ts",
  webServer: undefined,
  use: {
    ...existing.use,
    baseURL,
    // The older journey fixture predates the server-backed activation endpoint.
    // Defer that unrelated overlay without changing completion or its tests.
    ...(regression ? { storageState: { cookies: [], origins: [{
      origin: new URL(baseURL).origin,
      localStorage: [{ name: "fayaflex_activation_deferred_journey-challenge-member", value: "true" }],
    }] } } : {}),
  },
  outputDir: regression ? "/tmp/task28-regression-results" : "/tmp/task28-playwright-results",
});
