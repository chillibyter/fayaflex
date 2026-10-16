import test from "node:test";
import assert from "node:assert/strict";
import { APP_STORE_URL, GOOGLE_PLAY_URL, workoutShareText } from "./workout-share";

test("workout sharing preserves the summary and includes each store once", () => {
  const summary = "Completed a Boxing workout — 46 min • 2.65 km • 307 cal • 125 bpm avg • 3.5 km/h avg";
  const text = workoutShareText(summary);
  assert.ok(text.startsWith(summary));
  assert.equal(text.split(APP_STORE_URL).length - 1, 1);
  assert.equal(text.split(GOOGLE_PLAY_URL).length - 1, 1);
  assert.ok(text.includes(`iPhone: ${APP_STORE_URL}`));
  assert.ok(text.includes(`Android: ${GOOGLE_PLAY_URL}`));
});

test("empty workout summary still shares both download links", () => {
  const text = workoutShareText("  ");
  assert.ok(text.startsWith("Just crushed a workout on FayaFlex!"));
  assert.ok(text.includes(APP_STORE_URL));
  assert.ok(text.includes(GOOGLE_PLAY_URL));
});

test("social intent encoding preserves both links and the workout", () => {
  const text = workoutShareText("Cycling • 651 cal");
  for (const base of ["https://wa.me/", "https://twitter.com/intent/tweet"]) {
    const url = new URL(`${base}?text=${encodeURIComponent(text)}`);
    assert.equal(url.searchParams.get("text"), text);
  }
});
