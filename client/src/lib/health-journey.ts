import { trackEvent } from './analytics';

export type HealthProvider = 'apple_health' | 'android_health' | 'huawei_health' | 'garmin_connect' | 'native_health' | 'multiple';
export type HealthLocation = 'health_devices' | 'bottom_navigation' | 'automatic_sync' | 'oauth_callback';
export type HealthFailureReason = 'service_unavailable' | 'permission_unavailable' | 'read_failed' | 'upload_failed' | 'invalid_response' | 'unknown';
export type HealthSyncOutcome = 'data_synced' | 'no_new_data';

export class HealthJourneyError extends Error {
  constructor(public readonly reason: HealthFailureReason, message: string) {
    super(message);
    this.name = 'HealthJourneyError';
  }
}

export function healthFailureReason(error: unknown): HealthFailureReason {
  return error instanceof HealthJourneyError ? error.reason : 'unknown';
}

/** Only acknowledge an outcome supported by a valid server response. */
export function healthSyncOutcome(body: unknown): HealthSyncOutcome {
  if (!body || typeof body !== 'object') {
    throw new HealthJourneyError('invalid_response', 'The sync response could not be confirmed. Please retry.');
  }
  const { synced, feedPosted } = body as { synced?: unknown; feedPosted?: unknown };
  const validCount = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0;
  if (!validCount(synced) || (feedPosted !== undefined && !validCount(feedPosted))) {
    throw new HealthJourneyError('invalid_response', 'The sync response could not be confirmed. Please retry.');
  }
  return synced > 0 || (typeof feedPosted === 'number' && feedPosted > 0) ? 'data_synced' : 'no_new_data';
}

export async function readHealthSyncOutcome(response: Response): Promise<HealthSyncOutcome> {
  if (!response.ok) {
    throw new HealthJourneyError('upload_failed', 'The sync could not be completed. Please retry.');
  }
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new HealthJourneyError('invalid_response', 'The sync response could not be confirmed. Please retry.');
  }
  return healthSyncOutcome(body);
}

/** One terminal event per successful attempt, not a success plus a no-data event. */
export function trackHealthSyncOutcome(provider: HealthProvider, location: HealthLocation, outcome: HealthSyncOutcome) {
  trackEvent(outcome === 'data_synced' ? 'health_sync_completed' : 'health_sync_no_data', { provider, location, outcome });
}

/** Bounded in-memory throttling: no IDs, timestamps or measurements are sent. */
export function createAutoHealthReporter(cooldownMs = 15 * 60 * 1000) {
  const reported = new Map<string, number>();
  return (provider: HealthProvider, outcome: HealthSyncOutcome | 'failed', reason: HealthFailureReason = 'unknown', now = Date.now()) => {
    const key = `${provider}:${outcome}:${outcome === 'failed' ? reason : ''}`;
    const previous = reported.get(key);
    if (previous !== undefined && now - previous < cooldownMs) return;
    if (reported.size >= 32 && !reported.has(key)) reported.delete(reported.keys().next().value!);
    reported.set(key, now);
    if (outcome === 'failed') {
      if (reason === 'permission_unavailable') {
        trackEvent('health_permission_attention', { provider, location: 'automatic_sync', reason: 'check_not_granted' });
      }
      trackEvent('health_sync_failed', { provider, location: 'automatic_sync', reason, outcome: 'failed' });
    } else {
      trackHealthSyncOutcome(provider, 'automatic_sync', outcome);
    }
  };
}

export function formatHealthLastSync(lastSyncAt: Date | string | null, now = Date.now()): string {
  if (!lastSyncAt) return 'Not yet recorded';
  const timestamp = new Date(lastSyncAt).getTime();
  if (!Number.isFinite(timestamp) || timestamp > now) return 'Unavailable';
  const minutes = Math.floor((now - timestamp) / 60000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}