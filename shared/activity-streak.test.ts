import test from "node:test";
import assert from "node:assert/strict";
import { getActiveDates, getActivityStreaks, qualifiesForStreak } from "./activity-streak";

const now = new Date("2026-11-22T12:00:00Z");
const active = (...dates: string[]) => dates.map(date => ({ date, steps: 1 }));
test("empty, zero-only, and old-only history have no current streak", () => {
  assert.deepEqual(getActivityStreaks([], now), { current: 0, longest: 0 });
  assert.deepEqual(getActivityStreaks([{ date: "2026-11-22", steps: 0, calories: 0 }], now), { current: 0, longest: 0 });
  assert.deepEqual(getActivityStreaks(active("2026-11-19", "2026-11-20"), now), { current: 0, longest: 2 });
});
test("today or yesterday anchors a streak, but a missed full day breaks it", () => {
  assert.deepEqual(getActivityStreaks(active("2026-11-20", "2026-11-21", "2026-11-22"), now), { current: 3, longest: 3 });
  assert.deepEqual(getActivityStreaks(active("2026-11-20", "2026-11-21"), now), { current: 2, longest: 2 });
  assert.deepEqual(getActivityStreaks(active("2026-11-19", "2026-11-20", "2026-11-22"), now), { current: 1, longest: 2 });
});
test("duplicate rows and order cannot inflate the daily count", () => {
  assert.deepEqual(getActivityStreaks(active("2026-11-22", "2026-11-21", "2026-11-22", "2026-11-21"), now),
    { current: 2, longest: 2 });
});
test("future dates do not replace the current anchor or earn historical badges", () => {
  assert.deepEqual(getActivityStreaks(active("2026-11-21", "2026-11-22", "2026-11-23", "2026-11-24"), now),
    { current: 2, longest: 2 });
  assert.deepEqual(getActivityStreaks(active("2026-11-23"), now), { current: 0, longest: 0 });
});
test("SAST midnight, not the server's local midnight, closes a missed day", () => {
  const rows = active("2026-11-20", "2026-11-21");
  assert.equal(getActivityStreaks(rows, new Date("2026-11-22T21:59:59Z")).current, 2);
  assert.equal(getActivityStreaks(rows, new Date("2026-11-22T22:00:00Z")).current, 0);
  assert.equal(getActivityStreaks(active("2026-11-23"), new Date("2026-11-22T22:00:00Z")).current, 1);
});
test("month, year and leap-day boundaries are consecutive calendar days", () => {
  assert.equal(getActivityStreaks(active("2025-12-31", "2026-01-01"), new Date("2026-01-01T12:00Z")).current, 2);
  assert.equal(getActivityStreaks(active("2024-02-28", "2024-02-29", "2024-03-01"), new Date("2024-03-01T12:00Z")).current, 3);
});
test("invalid dates are ignored rather than normalized into a valid day", () => {
  assert.deepEqual(getActivityStreaks(active("2026-02-30", "2026-11-31", "", "not-a-date", "2026-1-1"), now),
    { current: 0, longest: 0 });
});
test("a workout or any positive activity metric qualifies without hitting a target", () => {
  for (const metric of ["calories", "steps", "durationMinutes", "distanceMeters"]) {
    assert.equal(qualifiesForStreak({ date: "2026-11-22", [metric]: 1 }), true);
  }
  assert.equal(qualifiesForStreak({ date: "2026-11-22", workoutType: "walking" }), true);
  assert.equal(qualifiesForStreak({ date: "2026-11-22", workoutType: " ", steps: -1, calories: NaN, distanceMeters: Infinity }), false);
});
test("historical backfill and corrections recalculate without cached counter values", () => {
  const rows = active("2026-11-20", "2026-11-22");
  assert.equal(getActivityStreaks(rows, now).current, 1);
  rows.push(...active("2026-11-21"));
  assert.equal(getActivityStreaks(rows, now).current, 3);
  rows[2].steps = 0;
  assert.equal(getActivityStreaks(rows, now).current, 1);
});
test("active dates match the streak rule, dedupe, skip blanks/future days and are sorted", () => {
  const rows = [...active("2026-11-20", "2026-11-18", "2026-11-20"),
    { date: "2026-11-19", calories: 0, steps: 0 }, ...active("2026-11-25")];
  assert.deepEqual(getActiveDates(rows, new Date("2026-11-22T12:00Z")), ["2026-11-18", "2026-11-20"]);
  assert.deepEqual(getActiveDates(active("2025-01-01", "2026-11-22"), new Date("2026-11-22T12:00Z"), 30), ["2026-11-22"]);
});
