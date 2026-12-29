import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { measurementBridge } from '../client/src/lib/metaMeasurement';

function fixture(native = true, available = true) {
  const state = { configured: true, enabled: false, blocked: false };
  const events: unknown[] = [];
  const plugin = {
    async start() { events.push('start'); return state; },
    async status() { return state; },
    async change({enabled}: {enabled: boolean}) { state.enabled = enabled; return state; },
    async record(data: unknown) { events.push(data); },
  };
  const bridge = measurementBridge({isNativePlatform: () => native, isPluginAvailable: n => n === 'MetaMeasurement' && available}, plugin);
  return { bridge, events, state, plugin };
}
test('website and older native versions never call Meta', async () => {
  for (const f of [fixture(false), fixture(true, false)]) {
    await f.bridge.start();
    assert.equal(await f.bridge.change(true), null);
    await f.bridge.record('registration');
    assert.deepEqual(f.events, []);
  }
});
test('deny, grant, withdraw and OS denial apply to each event; no backfill or arbitrary parameters', async () => {
  const {bridge, events, state} = fixture();
  await bridge.start();
  await bridge.record('registration');
  await bridge.change(true);
  await bridge.record('registration');
  await bridge.record('tutorial');
  await bridge.record('workout' as never);
  state.blocked = true;
  await bridge.record('tutorial');
  state.blocked = false;
  state.configured = false;
  await bridge.record('registration');
  state.configured = true;
  await bridge.change(false);
  await bridge.record('registration');
  assert.deepEqual(events, ['start', {event:'registration'}, {event:'tutorial'}]);
});
test('plugin errors cannot break registration', async () => {
  const {bridge, plugin} = fixture();
  plugin.status = async () => { throw Error('test failure'); };
  await assert.doesNotReject(bridge.record('registration'));
});
test('completion only on success, not a skip, social login or sign-up intent', () => {
  const source = (file: string) => readFileSync(file, 'utf8');
  assert.match(source('client/src/components/SocialAuthButtons.tsx'), /if \(user.accountCreated === true\) void metaMeasurement.record\("registration"\)/);
  assert.equal(source('server/auth.ts').match(/token, accountCreated \}/g)?.length,2);
  assert.match(source('client/src/hooks/use-auth.tsx'), /onSuccess: \(response: AuthResponse\) => \{\s+void metaMeasurement.record\("registration"\)/);
  assert.match(source('client/src/App.tsx'), /record\("tutorial"\);\s+handleOnboardingComplete\(\);\s+\}\}\s+onSkip=\{handleOnboardingComplete\}/);
});
test('Android sync is repeatable and disables automatic startup and advertising ID access', () => {
  const root = mkdtempSync(join(tmpdir(), 'meta-sync-'));
  try {
    const dir = join(root,'src/main/java/com/FayaFlex/App');
    mkdirSync(dir,{recursive:true});
    writeFileSync(join(root,'build.gradle'), 'defaultConfig {\n}\ndependencies {\n}');
    writeFileSync(join(dir,'MainActivity.java'),'super.onCreate(savedInstanceState);');
    const manifest = join(root,'src/main/AndroidManifest.xml');
    writeFileSync(manifest,'<manifest xmlns:android="http://schemas.android.com/apk/res/android"><application\n android:label="Test"><activity\n            android:configChanges="orientation"/></application></manifest>');
    const sync = () => execFileSync(process.execPath,['native/meta/prepare-android.mjs',root]);
    sync(); const text = readFileSync(manifest,'utf8'); sync();
    assert.equal(readFileSync(manifest,'utf8'),text);
    assert.match(text,/FacebookInitProvider" tools:node="remove"/);
    assert.match(text,/AdvertiserIDCollectionEnabled" android:value="false"/);
    assert.equal(readFileSync(join(dir,'MainActivity.java'),'utf8').match(/registerPlugin/g)?.length,1);
    assert.equal(readFileSync(join(root,'build.gradle'),'utf8').match(/facebook-core/g)?.length,1);
  } finally { rmSync(root,{recursive:true,force:true}); }
});
