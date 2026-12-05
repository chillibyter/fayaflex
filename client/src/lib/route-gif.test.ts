import test from "node:test";
import assert from "node:assert/strict";
import { routeArrowPoses } from "./route-gif";

test("GIF arrow starts at the route start, ends at the finish and faces travel", () => {
  const poses = routeArrowPoses([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], 5);
  assert.equal(poses.length, 5);
  assert.deepEqual([poses[0].x, poses[0].y, poses[0].angle], [0, 0, 0]);
  assert.deepEqual([poses[4].x, poses[4].y, poses[4].angle], [100, 100, 90]);
  assert.deepEqual([poses[2].x, poses[2].y], [100, 0]);
});

test("routes too short to animate produce no frames", () => {
  assert.deepEqual(routeArrowPoses([], 40), []);
  assert.deepEqual(routeArrowPoses([{ x: 5, y: 5 }, { x: 5, y: 5 }], 40), []);
});
