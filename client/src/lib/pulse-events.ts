/** Pulse v1: categorical journey events, never health values or account details. */
export const PULSE_EVENTS = [
  "signup", "health_connect", "activity_logged", "post_created", "reaction_added",
  "sync_success", "sync_fail", "challenge_created", "challenge_joined", "stake_set",
] as const;
export type PulseEvent = typeof PULSE_EVENTS[number];
export type PulseProperties = Record<string, unknown>;

const dimensions: Record<string, readonly string[]> = {
  method: ["password", "google", "apple", "passkey"],
  provider: ["apple_health", "android_health", "huawei_health", "garmin_connect", "native_health", "multiple"],
  source: ["manual", "synced", "tracked"],
  location: ["health_devices", "bottom_navigation", "automatic_sync", "oauth_callback",
    "log_activity_dialog", "data_entry_form", "track_activity", "challenge_detail",
    "team_feed", "home_feed", "challenge", "stake", "signup"],
  outcome: ["connected", "data_synced", "no_new_data", "failed"],
  reason: ["service_unavailable", "permission_unavailable", "read_failed", "upload_failed", "invalid_response", "unknown"],
  entry_type: ["team", "individual"],
  role: ["owner", "participant"],
  reaction: ["strong", "fire", "clap"],
};

export function isPulseEvent(name: string): name is PulseEvent {
  return (PULSE_EVENTS as readonly string[]).includes(name);
}

export function cleanPulseProperties(data: PulseProperties = {}): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [key, allowed] of Object.entries(dimensions)) {
    if (typeof data[key] === "string" && allowed.includes(data[key] as string)) {
      safe[key] = data[key] as string;
    }
  }
  return safe;
}

/** Map confirmed existing outcomes, not intent or an OAuth button click. */
export function pulseFromExistingEvent(name: string, data: PulseProperties = {}):
  { event: PulseEvent; properties: PulseProperties } | null {
  if (name === "auth_completed" && data.intent === "signup" && data.method === "password") {
    return { event: "signup", properties: { method: "password" } };
  }
  if (name === "health_connected") {
    return { event: "health_connect", properties: { ...data, outcome: "connected" } };
  }
  if (name === "health_sync_completed" || name === "health_sync_no_data") {
    return { event: "sync_success", properties: {
      ...data, outcome: name === "health_sync_completed" ? "data_synced" : "no_new_data",
    } };
  }
  if (name === "health_sync_failed") {
    return { event: "sync_fail", properties: { ...data, outcome: "failed" } };
  }
  if (name === "global_challenge_entry_succeeded") {
    return { event: "challenge_joined", properties: data };
  }
  return isPulseEvent(name) ? { event: name, properties: data } : null;
}

/** Replace SDK-added properties too: URLs/referrers can contain private IDs. */
export function safePulseEnvelope(
  event: string,
  properties: PulseProperties,
  environment: "development" | "production",
) {
  if (!isPulseEvent(event)) return null;
  const safe: PulseProperties = {
    ...cleanPulseProperties(properties),
    schema_version: "pulse_v1",
    environment,
    instrumentation_test: false,
    $process_person_profile: false,
    $geoip_disable: true,
  };
  // Only SDK-generated anonymous identity is retained; never identify members.
  if (typeof properties.distinct_id === "string") safe.distinct_id = properties.distinct_id;
  if (typeof properties.token === "string") safe.token = properties.token;
  if (environment === "development" && properties.instrumentation_test === true &&
    typeof properties.verification_run === "string" &&
    /^[0-9a-f-]{36}$/.test(properties.verification_run)) {
    safe.instrumentation_test = true;
    safe.verification_run = properties.verification_run;
  }
  return safe;
}
