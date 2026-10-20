import test from "node:test";
import assert from "node:assert/strict";
import { encodePolyline } from "../../../shared/polyline";
import { visibleWorkoutRoute } from "./visible-workout-route";

const points = Array.from({ length: 11 }, (_, i) => ({ lat: 51 + i * 0.001, lng: -0.1 }));
const polyline = encodePolyline(points);

test("exact routes preserve visible points, while hidden routes return nothing", () => {
  assert.deepEqual(visibleWorkoutRoute(polyline, "exact"), points);
  assert.deepEqual(visibleWorkoutRoute(polyline, "hidden"), []);
});

test("fuzzed routes never fall back to the private endpoints", () => {
  const visible = visibleWorkoutRoute(polyline, "fuzzed");
  assert.ok(visible.length >= 2);
  assert.notDeepEqual(visible[0], points[0]);
  assert.notDeepEqual(visible.at(-1), points.at(-1));
  assert.deepEqual(visibleWorkoutRoute(encodePolyline(points.slice(0, 3)), "fuzzed"), []);
});

test("missing, truncated, malformed, out-of-range and one-point routes are rejected", () => {
  for (const invalid of [null, undefined, "", "?", "??_", "~~~~~~~", "bad route", "€",
    encodePolyline([{ lat: 91, lng: 0 }, { lat: 92, lng: 0 }]),
    encodePolyline([points[0]])]) {
    assert.deepEqual(visibleWorkoutRoute(invalid, "exact"), [], String(invalid));
  }
});
