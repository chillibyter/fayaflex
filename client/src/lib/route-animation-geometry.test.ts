import test from "node:test";
import assert from "node:assert/strict";
import { buildRouteTrack, sampleRouteTrack } from "./route-animation-geometry";

test("starts and finishes at the supplied visible endpoints", () => {
  const track = buildRouteTrack([{ x: 8, y: 4 }, { x: 11, y: 8 }]);
  assert.deepEqual(sampleRouteTrack(track, 0), { x: 8, y: 4, angle: Math.atan2(4, 3) * 180 / Math.PI });
  assert.equal(sampleRouteTrack(track, 1)?.x, 11);
  assert.equal(sampleRouteTrack(track, 1)?.y, 8);
});

test("segment timing is proportional to distance, not point count", () => {
  const track = buildRouteTrack([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 30 }]);
  assert.deepEqual(sampleRouteTrack(track, 0.125), { x: 5, y: 0, angle: 0 });
  assert.deepEqual(sampleRouteTrack(track, 0.5), { x: 10, y: 10, angle: 90 });
});

test("heading follows each segment, including the final segment", () => {
  const track = buildRouteTrack([{ x: 0, y: 0 }, { x: -10, y: 0 }, { x: -10, y: -10 }]);
  assert.equal(sampleRouteTrack(track, 0)?.angle, 180);
  assert.equal(sampleRouteTrack(track, 0.75)?.angle, -90);
  assert.equal(sampleRouteTrack(track, 1)?.angle, -90);
});

test("duplicate and zero-length routes remain finite", () => {
  const track = buildRouteTrack([{ x: 3, y: 7 }, { x: 3, y: 7 }, { x: 3, y: 7 }]);
  assert.equal(track.length, 0);
  assert.deepEqual(sampleRouteTrack(track, 0.5), { x: 3, y: 7, angle: 0 });
  assert.equal(sampleRouteTrack(buildRouteTrack([]), 0), null);
  const mixed = buildRouteTrack([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }]);
  assert.deepEqual(sampleRouteTrack(mixed, 0.5), { x: 5, y: 0, angle: 0 });
});

test("progress is clamped and non-finite coordinates cannot poison frames", () => {
  const track = buildRouteTrack([{ x: NaN, y: 0 }, { x: 0, y: 0 }, { x: 10, y: 0 }]);
  assert.equal(sampleRouteTrack(track, -2)?.x, 0);
  assert.equal(sampleRouteTrack(track, 2)?.x, 10);
  assert.equal(sampleRouteTrack(track, NaN)?.x, 0);
});
