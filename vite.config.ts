import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import runtimeErrorOverlay from "@replit/vite-plugin-runtime-error-modal";

// Validate before bundling: a mistakenly supplied personal API key must never
// be exposed by Vite's normal VITE_* environment expansion.
const posthogProjectToken = (process.env.VITE_POSTHOG_KEY || "").trim();
const safePosthogProjectToken = /^phc_[a-zA-Z0-9]+$/.test(posthogProjectToken)
  ? posthogProjectToken : "";
if (posthogProjectToken && !safePosthogProjectToken) {
  console.warn("[Analytics] Supplied PostHog value is not a supported project token; excluded from browser build.");
}

export default defineConfig({
  envPrefix: ["VITE_GOOGLE_", "VITE_CLERK_", "VITE_MAPTILER_", "VITE_POSTHOG_HOST"],
  // MapTiler map keys are browser-visible credentials, not admin/service tokens.
  // Restrict this key's allowed origins in MapTiler Cloud before publishing.
  define: {
    "import.meta.env.VITE_POSTHOG_KEY": JSON.stringify(safePosthogProjectToken),
    "import.meta.env.VITE_MAPTILER_API_KEY": JSON.stringify(
      (process.env.MAPTILER_API_KEY || "").trim(),
    ),
  },
  plugins: [
    react(),
    runtimeErrorOverlay(),
    ...(process.env.NODE_ENV !== "production" &&
    process.env.REPL_ID !== undefined
      ? [
          await import("@replit/vite-plugin-cartographer").then((m) =>
            m.cartographer(),
          ),
          await import("@replit/vite-plugin-dev-banner").then((m) =>
            m.devBanner(),
          ),
        ]
      : []),
  ],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "client", "src"),
      "@shared": path.resolve(import.meta.dirname, "shared"),
      "@assets": path.resolve(import.meta.dirname, "attached_assets"),
    },
  },
  root: path.resolve(import.meta.dirname, "client"),
  build: {
    outDir: path.resolve(import.meta.dirname, "dist/public"),
    emptyOutDir: true,
  },
  server: {
    fs: {
      strict: true,
      deny: ["**/.*"],
    },
  },
});
