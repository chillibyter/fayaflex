import { defineConfig, mergeConfig } from "vite";
import path from "node:path";
import base from "../../vite.config";

// Test-only build: never published, and never uses a real analytics token.
export default mergeConfig(base, defineConfig({
  define: {
    "import.meta.env.VITE_POSTHOG_KEY": JSON.stringify("phc_PulseProductionVerificationOnly"),
    "import.meta.env.VITE_POSTHOG_HOST": JSON.stringify("https://eu.i.posthog.com"),
  },
  build: {
    outDir: "/tmp/pulse-production-verification",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        app: path.resolve("client/index.html"),
        probe: path.resolve("tests/instrumentation/transport-probe.ts"),
      },
      preserveEntrySignatures: "strict",
    },
  },
}));
