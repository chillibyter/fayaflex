import { pulseFromExistingEvent } from "./pulse-events";
import { trackPulseEvent } from "./pulse-analytics";

type AnalyticsData = Record<string, string | number | boolean>;

declare global {
  interface Window {
    umami?: {
      track(name: string, data?: AnalyticsData): void | Promise<unknown>;
    };
  }
}

/** Only send fixed categorical dimensions, never account or health details. */
export function trackEvent(name: string, data?: AnalyticsData): void {
  if (typeof window === "undefined") return;
  const pulse = pulseFromExistingEvent(name, data);
  if (pulse) trackPulseEvent(pulse.event, pulse.properties);
  try {
    const result = window.umami?.track(name, data);
    if (result) void Promise.resolve(result).catch(() => {});
  } catch {
    // Analytics must never interrupt the user's action.
  }
}