import { defineConfig } from "playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: "pulse-audit.spec.ts",
  timeout: 180_000,
  workers: 1,
  retries: 0,
  grep: process.env.PULSE_AUDIT_ALL === "1" ? undefined : /component inventory|Home setup verifies|Activation report shows|LogSheet supports|Sync copy|Teams pairs|global leaderboard keeps|simpler experience|owner can switch|real Home orders|preserves layout|workout-first composer supports|Pulse pill|both themes|all seven noncash|custom, back|real TeamLeaderboard|real finalized|notification variants|interleaves|sheet and review|light\/dark 320\/390/,
  reporter: "list",
  outputDir: "/tmp/pulse-accessibility-traces",
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL,
    serviceWorkers: "block",
    launchOptions: { executablePath: "/repl/tools/bin/chromium" },
  },
});
