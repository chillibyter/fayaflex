import test from "node:test";
import assert from "node:assert/strict";
import { mapTileUrl, MAP_ATTRIBUTION } from "./maptiler";

test("default dark outdoor and satellite styles use MapTiler 256px tiles", () => {
  assert.equal(mapTileUrl("streets", "example"), "https://api.maptiler.com/maps/outdoor-v4-dark/256/{z}/{x}/{y}.png?key=example");
  assert.equal(mapTileUrl("satellite", "example"), "https://api.maptiler.com/maps/hybrid/256/{z}/{x}/{y}.png?key=example");
});

test("missing credentials never request anonymous provider tiles", () => {
  for (const key of [undefined, "", "  "]) {
    assert.equal(mapTileUrl("streets", key), null);
    assert.equal(mapTileUrl("satellite", key), null);
  }
});

test("credentials are trimmed and URL encoded", () => {
  assert.ok(mapTileUrl("streets", " a&b ")?.endsWith("?key=a%26b"));
});

test("attribution includes both providers and safe links", () => {
  assert.ok(MAP_ATTRIBUTION.includes("https://www.maptiler.com/copyright/"));
  assert.ok(MAP_ATTRIBUTION.includes("https://www.openstreetmap.org/copyright"));
  assert.equal((MAP_ATTRIBUTION.match(/noopener noreferrer/g) || []).length, 2);
});
