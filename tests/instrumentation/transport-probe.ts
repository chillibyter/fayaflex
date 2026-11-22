import posthog from "posthog-js";
import { initPulseAnalytics, sendPulseTestEvents } from "../../client/src/lib/pulse-analytics";
import { trackEvent } from "../../client/src/lib/analytics";

// Separate Rollup entry for verification only. Not imported by the application.
export async function prepare() {
  if (!import.meta.env.PROD) throw new Error("Production build required");
  if (!await initPulseAnalytics()) throw new Error("Analytics did not initialize");
  // This is the same SDK singleton used by the app, in an isolated test browser.
  posthog.set_config({
    opt_out_useragent_filter: true,
    request_batching: false,
    disable_compression: true,
  });
  return {
    production: import.meta.env.PROD,
    autocapture: posthog.config.autocapture,
    recordingDisabled: posthog.config.disable_session_recording,
    personProfiles: posthog.config.person_profiles,
  };
}

export function outcome(name: string, properties: Record<string, unknown>) {
  trackEvent(name, properties as Record<string, string>);
}

export function sdkNoise() {
  posthog.capture("$pageview", { $current_url: "https://private.example.test" });
  posthog.capture("signup", {
    method: "password", email: "private@example.test", calories: 765,
    $set: { name: "Private member" }, $current_url: "https://private.example.test",
    instrumentation_test: true, verification_run: "12345678-1234-1234-1234-123456789abc",
  });
}

export async function developmentHookIsBlocked() {
  try {
    await sendPulseTestEvents("12345678-1234-1234-1234-123456789abc");
    return false;
  } catch { return true; }
}
