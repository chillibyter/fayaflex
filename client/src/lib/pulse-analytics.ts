import type { PostHog } from "posthog-js";
import {
  PULSE_EVENTS, cleanPulseProperties, isPulseEvent, safePulseEnvelope,
  type PulseEvent, type PulseProperties,
} from "./pulse-events";

let client: PostHog | undefined;
let initialization: Promise<boolean> | undefined;
let initializationFinished = false;
const pending: Array<{ event: PulseEvent; properties: PulseProperties }> = [];
const environment = import.meta.env?.PROD ? "production" : "development";

export function initPulseAnalytics(): Promise<boolean> {
  if (initialization) return initialization;
  initialization = (async () => {
    const key = (import.meta.env && import.meta.env.VITE_POSTHOG_KEY)?.trim();
    const host = (import.meta.env && import.meta.env.VITE_POSTHOG_HOST)?.trim();
    if (!key || !host) {
      console.warn("[Analytics] PostHog is not configured; Pulse events are disabled.");
      pending.length = 0;
      return false;
    }
    // Never expose a personal/admin key through browser initialization.
    if (!key.startsWith("phc_") || !["https://us.i.posthog.com", "https://eu.i.posthog.com"].includes(host)) {
      console.warn("[Analytics] PostHog configuration rejected; use a project token and a supported capture host.");
      pending.length = 0;
      return false;
    }
    try {
      const { default: posthog } = await import("posthog-js");
      posthog.init(key, {
        api_host: host,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        capture_performance: false,
        capture_exceptions: false,
        disable_session_recording: true,
        enable_recording_console_log: false,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        person_profiles: "never",
        persistence: "localStorage",
        ip: false,
        before_send: (event) => {
          const properties = safePulseEnvelope(event.event, event.properties, environment);
          return properties ? {
            event: event.event, uuid: event.uuid, timestamp: event.timestamp, properties,
          } : null;
        },
      });
      client = posthog;
      for (const item of pending.splice(0)) client.capture(item.event, item.properties);
      return true;
    } catch {
      pending.length = 0;
      console.warn("[Analytics] PostHog could not initialize; app actions remain available.");
      return false;
    }
  })().finally(() => { initializationFinished = true; });
  return initialization;
}

export function trackPulseEvent(event: PulseEvent, properties: PulseProperties = {}): void {
  if (typeof window === "undefined" || !isPulseEvent(event)) return;
  const safe = cleanPulseProperties(properties);
  try {
    if (client) client.capture(event, safe);
    else if (!initializationFinished && pending.length < 50) {
      pending.push({ event, properties: safe });
      void initPulseAnalytics();
    }
  } catch {
    // An analytics failure must not turn a successful user action into a failure.
  }
}

/** Explicit developer-only smoke test. Never called by normal app startup. */
export async function sendPulseTestEvents(runId: string): Promise<string[]> {
  if (!import.meta.env.DEV || !/^[0-9a-f-]{36}$/.test(runId)) {
    throw new Error("Pulse verification is only available in development with a random run ID.");
  }
  if (!await initPulseAnalytics() || !client) throw new Error("PostHog is not configured.");
  for (const event of PULSE_EVENTS) {
    const captured = client.capture(
      event, { instrumentation_test: true, verification_run: runId }, { send_instantly: true },
    );
    if (!captured) throw new Error(`PostHog declined ${event}; check browser consent or bot filtering.`);
  }
  return [...PULSE_EVENTS];
}
