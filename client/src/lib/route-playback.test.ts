import test from "node:test";
import assert from "node:assert/strict";
import { createRoutePlayback } from "./route-playback";

test("completion follows first arrival, not wall time, and is emitted once", () => {
  let completions = 0;
  const playback = createRoutePlayback(() => completions++);
  assert.equal(playback.frame(100), 0);
  assert.equal(playback.frame(4099), 3999 / 8000);
  assert.equal(completions, 0);
  playback.pause();
  // A hidden tab/offscreen interval must not advance the route.
  assert.equal(playback.frame(100000), 3999 / 8000);
  assert.equal(completions, 0);
  assert.equal(playback.frame(104001), 1);
  assert.equal(completions, 1);
  playback.frame(113000);
  playback.complete();
  assert.equal(completions, 1);
});

test("reduced motion and non-animatable paths can settle immediately", () => {
  let completions = 0;
  const playback = createRoutePlayback(() => completions++);
  playback.complete();
  playback.complete();
  assert.equal(completions, 1);
});

test("a fresh replay has a fresh completion notification", () => {
  let completions = 0;
  for (let replay = 0; replay < 2; replay++) {
    const playback = createRoutePlayback(() => completions++);
    playback.frame(0);
    playback.frame(8000);
  }
  assert.equal(completions, 2);
});
