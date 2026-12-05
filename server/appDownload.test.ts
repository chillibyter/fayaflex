import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { appDownload, APPLE_STORE, ANDROID_STORE, storeForDevice } from "./appDownload";

test("device routing and public fallback use fixed destinations with no caching", async () => {
  assert.equal(storeForDevice("Mozilla Android 14"), ANDROID_STORE);
  assert.equal(storeForDevice("Mozilla iPhone"), APPLE_STORE);
  assert.equal(storeForDevice("Mozilla iPad"), APPLE_STORE);
  assert.equal(storeForDevice("Windows NT"), null);
  assert.equal(storeForDevice(""), null);
  // Preview bots get the tagged page, even when their user agent mentions a phone.
  assert.equal(storeForDevice("WhatsApp/2.24.1 Android"), null);
  assert.equal(storeForDevice("facebookexternalhit/1.1 iPhone"), null);
  const app = express();
  app.get("/download", appDownload);
  const server = app.listen(0);
  try {
    await new Promise<void>(resolve => server.on("listening", resolve));
    const port = (server.address() as { port: number }).port;
    for (const [ua, target] of [["Android", ANDROID_STORE], ["iPhone", APPLE_STORE], ["iPad", APPLE_STORE]]) {
      const response = await fetch(`http://127.0.0.1:${port}/download?redirect=https://example.org`, {
        headers: { "user-agent": ua }, redirect: "manual",
      });
      assert.equal(response.status, 302);
      assert.equal(response.headers.get("location"), target);
      assert.equal(response.headers.get("cache-control"), "no-store");
      assert.match(response.headers.get("vary")!, /User-Agent/);
    }
    const fallback = await fetch(`http://127.0.0.1:${port}/download`, { headers: { "user-agent": "Macintosh" } });
    assert.equal(fallback.status, 200);
    const html = await fallback.text();
    assert.ok(html.includes(APPLE_STORE) && html.includes(ANDROID_STORE));
    assert.ok(html.includes("navigator.maxTouchPoints > 1"));
    assert.ok(html.includes('property="og:title"') && html.includes('property="og:image"'));
  } finally {
    server.close();
  }
});
