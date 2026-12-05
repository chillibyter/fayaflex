// Asks the member to turn health access back on when a sync shows it is off.
// Session-only state plus a per-provider "Not now" snooze so we never nag
// every minute while auto-sync keeps polling.

export type PermissionPromptProvider = "apple_health" | "android_health" | "huawei_health";
/** `revoked`: the app confirmed access is off (Android). `no_data`: a week with
 * no data at all, which on iPhone usually means access was turned off. */
export type PermissionPromptReason = "revoked" | "no_data";

export interface PermissionPromptRequest {
  provider: PermissionPromptProvider;
  reason: PermissionPromptReason;
  /** Run the sync again once access is back on. */
  retry: () => void;
}

const SNOOZE_MS = 24 * 60 * 60 * 1000;
const snoozeKey = (provider: string) => `fayaflex_health_prompt_snoozed_${provider}`;

let current: PermissionPromptRequest | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(listener => listener());

export function subscribeHealthPermissionPrompt(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function getHealthPermissionPrompt() { return current; }

function isSnoozed(provider: string, now: number) {
  try {
    const at = Number(localStorage.getItem(snoozeKey(provider)));
    return Number.isFinite(at) && at > 0 && now - at < SNOOZE_MS;
  } catch {
    return false;
  }
}

/**
 * Ask to show the prompt. Automatic checks respect the snooze; a sync the
 * member started themselves (`userInitiated`) always shows it.
 */
export function requestHealthPermissionPrompt(
  request: PermissionPromptRequest,
  options: { userInitiated?: boolean; now?: number } = {},
): boolean {
  if (current) return false;
  if (!options.userInitiated && isSnoozed(request.provider, options.now ?? Date.now())) return false;
  current = request;
  notify();
  return true;
}

/** Close the prompt. `snooze` hides automatic prompts for this provider for a day. */
export function closeHealthPermissionPrompt(options: { snooze?: boolean; now?: number } = {}) {
  if (!current) return;
  if (options.snooze) {
    try { localStorage.setItem(snoozeKey(current.provider), String(options.now ?? Date.now())); } catch { /* optional */ }
  }
  current = null;
  notify();
}

/** Access is confirmed again: forget any snooze so a future loss is reported. */
export function clearHealthPermissionSnooze(provider: string) {
  try { localStorage.removeItem(snoozeKey(provider)); } catch { /* optional */ }
}
