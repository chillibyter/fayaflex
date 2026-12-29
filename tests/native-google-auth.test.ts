import assert from "node:assert/strict";
import test from "node:test";
import { signInWithNativeGoogle } from "../client/src/lib/nativeGoogleAuth";

const clientId = "123-test.apps.googleusercontent.com";

test("missing or invalid client IDs never load or call native code", async () => {
  for (const value of [undefined, "", "  ", "invalid"]) {
    await assert.rejects(signInWithNativeGoogle(value, "android", async () => {
      assert.fail("Native plugin must not load");
    }), /not configured/);
  }
});

test("Android initializes before sign-in with a trimmed client ID", async () => {
  const calls: string[] = [];
  const result = await signInWithNativeGoogle(` ${clientId} `, "android", async () => ({
    async initialize(options) {
      calls.push("initialize");
      assert.equal(options.clientId, clientId);
      assert.equal(options.grantOfflineAccess, false);
    },
    async signIn(options) {
      calls.push("signIn");
      assert.equal(options.serverClientId, clientId);
      return { idToken: "test-token" };
    },
  }));
  assert.deepEqual(calls, ["initialize", "signIn"]);
  assert.equal(result.idToken, "test-token");
});

test("initialization failure does not proceed to sign-in", async () => {
  await assert.rejects(signInWithNativeGoogle(clientId, "android", async () => ({
    async initialize() { throw new Error("initialization rejected"); },
    async signIn() { assert.fail("Must not sign in"); },
  })), /initialization rejected/);
});

test("iOS retains plist initialization and receives the server client ID", async () => {
  await signInWithNativeGoogle(clientId, "ios", async () => ({
    async initialize() { assert.fail("iOS initializes from plist"); },
    async signIn(options) { assert.equal(options.serverClientId, clientId); },
  }));
});

test("sign-in cancellation is propagated for the existing cancellation UI", async () => {
  const cancellation = Object.assign(new Error("cancelled"), { code: "12501" });
  await assert.rejects(signInWithNativeGoogle(clientId, "android", async () => ({
    async initialize() {},
    async signIn() { throw cancellation; },
  })), error => error === cancellation);
});


test("Firebase Web client is available without environment overrides", async () => {
  const { GOOGLE_WEB_CLIENT_ID } = await import("../shared/googleOAuth");
  assert.match(GOOGLE_WEB_CLIENT_ID, /^389653262932-[\w-]+\.apps\.googleusercontent\.com$/);
  const fs = await import("node:fs");
  if (fs.existsSync("android/app/google-services.json")) {
    const firebase = JSON.parse(fs.readFileSync("android/app/google-services.json", "utf8"));
    const app = firebase.client.find((c: any) => c.client_info.android_client_info.package_name === "com.FayaFlex.App");
    assert.ok(app.oauth_client.some((c: any) => c.client_type === 3 && c.client_id === GOOGLE_WEB_CLIENT_ID));
  }
});

test('iOS GoogleSignIn 7 reads the optional code from a fresh result, not the user', async () => {
  const { readFileSync } = await import('node:fs');
  const swift = readFileSync('node_modules/@southdevs/capacitor-google-auth/ios/Plugin/Plugin.swift', 'utf8');
  assert.doesNotMatch(swift, /user\.serverAuthCode/);
  assert.match(swift, /serverAuthCode: signInResult\?\.serverAuthCode/);
  assert.match(swift, /serverAuthCode: String\? = nil/);
  assert.match(swift, /if self\.googleSignIn == nil[\s\S]+self\.loadSignInClient[\s\S]+self\.googleSignIn\.hasPreviousSignIn/);
});
