import { test } from "node:test";
import assert from "node:assert/strict";
import { trackEvent } from "./analytics";

test("journey tracking is optional, forwards categorical data, and never blocks actions", async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");
  try {
    Reflect.deleteProperty(globalThis, "window");
    assert.doesNotThrow(() => trackEvent("activation_viewed"));
    Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    assert.doesNotThrow(() => trackEvent("activation_viewed"));
    const calls: unknown[] = [];
    window.umami = { track: (name, data) => { calls.push({ name, data }); } };
    trackEvent("auth_completed", { method: "password", intent: "login" });
    assert.deepEqual(calls, [{ name: "auth_completed", data: { method: "password", intent: "login" } }]);
    window.umami = { track: () => { throw new Error("offline"); } };
    assert.doesNotThrow(() => trackEvent("auth_completed"));
    window.umami = { track: () => Promise.reject(new Error("offline")) };
    trackEvent("auth_completed");
    await new Promise(resolve => setTimeout(resolve, 0));
  } finally {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
  }
});