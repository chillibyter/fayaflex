import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAutoHealthReporter, formatHealthLastSync, healthFailureReason,
  HealthJourneyError, healthSyncOutcome, readHealthSyncOutcome, trackHealthSyncOutcome,
} from './health-journey';

test('server counts produce categorical outcomes, including workouts-only posts', () => {
  assert.equal(healthSyncOutcome({ synced: 1, feedPosted: 0 }), 'data_synced');
  assert.equal(healthSyncOutcome({ synced: 0, feedPosted: 1 }), 'data_synced');
  assert.equal(healthSyncOutcome({ synced: 0 }), 'no_new_data');
  for (const body of [null, {}, { synced: '1' }, { synced: -1 }, { synced: NaN }, { synced: 0.5 }, { synced: 0, feedPosted: '0' }]) {
    assert.throws(() => healthSyncOutcome(body), (error: unknown) => healthFailureReason(error) === 'invalid_response');
  }
});

test('HTTP and malformed JSON failures cannot masquerade as no new data', async () => {
  await assert.rejects(readHealthSyncOutcome(new Response('{}', { status: 503 })), (error: unknown) => healthFailureReason(error) === 'upload_failed');
  await assert.rejects(readHealthSyncOutcome(new Response('not-json')), (error: unknown) => healthFailureReason(error) === 'invalid_response');
  assert.equal(await readHealthSyncOutcome(Response.json({ synced: 0 })), 'no_new_data');
  assert.equal(healthFailureReason(new Error('private provider error')), 'unknown');
  assert.equal(healthFailureReason(new HealthJourneyError('read_failed', 'private detail')), 'read_failed');
});

test('no-data and success have exactly one terminal event, without measurements', () => {
  const events: { name: string; data: unknown }[] = [];
  const previous = globalThis.window;
  globalThis.window = { umami: { track: (name, data) => { events.push({ name, data }); } } } as Window & typeof globalThis;
  try {
    trackHealthSyncOutcome('apple_health', 'health_devices', 'data_synced');
    trackHealthSyncOutcome('garmin_connect', 'bottom_navigation', 'no_new_data');
    assert.deepEqual(events, [
      { name: 'health_sync_completed', data: { provider: 'apple_health', location: 'health_devices', outcome: 'data_synced' } },
      { name: 'health_sync_no_data', data: { provider: 'garmin_connect', location: 'bottom_navigation', outcome: 'no_new_data' } },
    ]);
  } finally {
    globalThis.window = previous;
  }
});

test('automatic outcomes throttle repeated results, not recovery or distinct failures', () => {
  const events: { name: string; data: unknown }[] = [];
  const previous = globalThis.window;
  globalThis.window = { umami: { track: (name, data) => { events.push({ name, data }); } } } as Window & typeof globalThis;
  try {
    const report = createAutoHealthReporter(1000);
    report('android_health', 'no_new_data', 'unknown', 0);
    report('android_health', 'no_new_data', 'unknown', 999);
    assert.equal(events.length, 1);
    report('android_health', 'data_synced', 'unknown', 999);
    report('android_health', 'failed', 'upload_failed', 999);
    report('android_health', 'failed', 'upload_failed', 1000);
    assert.equal(events.length, 3);
    report('android_health', 'no_new_data', 'unknown', 1000);
    assert.equal(events.length, 4);
    report('android_health', 'failed', 'permission_unavailable', 1000);
    report('android_health', 'failed', 'permission_unavailable', 1001);
    assert.equal(events.length, 6);
    assert.equal(events[4].name, 'health_permission_attention');
    assert.equal(events[5].name, 'health_sync_failed');
    assert.ok(events.every(event => Object.values(event.data as Record<string, unknown>).every(value => typeof value === 'string')));
  } finally {
    globalThis.window = previous;
  }
});

test('last sync check labels handle missing, corrupt and future times honestly', () => {
  const now = Date.parse('2026-10-01T12:00:00Z');
  assert.equal(formatHealthLastSync(null, now), 'Not yet recorded');
  assert.equal(formatHealthLastSync('corrupt', now), 'Unavailable');
  assert.equal(formatHealthLastSync('2026-10-02T12:00:00Z', now), 'Unavailable');
  assert.equal(formatHealthLastSync('2026-10-01T12:00:00Z', now), 'Just now');
  assert.equal(formatHealthLastSync('2026-10-01T11:58:00Z', now), '2m ago');
  assert.equal(formatHealthLastSync('2026-10-01T10:00:00Z', now), '2h ago');
  assert.equal(formatHealthLastSync('2026-09-29T12:00:00Z', now), '2d ago');
});