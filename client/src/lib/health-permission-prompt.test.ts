import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => { store.set(k, v); },
  removeItem: (k: string) => { store.delete(k); },
};
const prompt = await import('./health-permission-prompt');
const request = { provider: 'android_health' as const, reason: 'revoked' as const, retry: () => {} };

test('shows one prompt at a time and "Not now" pauses automatic prompts for a day', () => {
  assert.equal(prompt.requestHealthPermissionPrompt(request, { now: 0 }), true);
  assert.equal(prompt.requestHealthPermissionPrompt(request, { now: 0 }), false);
  prompt.closeHealthPermissionPrompt({ snooze: true, now: 1000 });
  assert.equal(prompt.getHealthPermissionPrompt(), null);
  assert.equal(prompt.requestHealthPermissionPrompt(request, { now: 2000 }), false);
  // A sync the member starts still shows it.
  assert.equal(prompt.requestHealthPermissionPrompt(request, { userInitiated: true, now: 2000 }), true);
  prompt.closeHealthPermissionPrompt();
  assert.equal(prompt.requestHealthPermissionPrompt(request, { now: 1000 + 25 * 3600_000 }), true);
  prompt.closeHealthPermissionPrompt({ snooze: true, now: 5000 });
  prompt.clearHealthPermissionSnooze('android_health');
  assert.equal(prompt.requestHealthPermissionPrompt(request, { now: 6000 }), true);
  prompt.closeHealthPermissionPrompt();
});
