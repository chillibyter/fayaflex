import test from "node:test";
import assert from "node:assert/strict";
import { resolveWorkoutType, type WorkoutType } from "./workout-type";

const aliases: ReadonlyArray<readonly [WorkoutType, readonly string[]]> = [
  ["running", ["running", "run", "jogging", "Trail Run", "trail running", "treadmill running", "treadmillrunning", "running intervals"]],
  ["walking", ["walking", "walk", "Indoor Walking", "Nordic Walking", "walking workout", "treadmill walking"]],
  ["cycling", ["cycling", "bike", "biking", "mountain bike", "mountain biking", "mountainbiking", "roadbiking", "spinning", "spin", "indoor ride", "WORKOUT_TYPE_BIKING_STATIONARY", "biking2"]],
  ["swimming", ["swim", "swimming", "open water swimming", "swimmingpool", "swimmingopenwater", "EXERCISE_TYPE_SWIMMING_POOL"]],
  ["boxing", ["Boxing", "boxing circuit", "shadowboxing", "boxing strength training"]],
  ["kickboxing", ["kickboxing", "kick boxing", "kick-boxing", "Kickboxing HIIT"]],
  ["strength", ["strength", "strength training", "strengthtraining", "weightlifting", "weight training", "Weight Lifting", "resistance training", "CrossFit", "calisthenics", "dumbbell workout"]],
  ["hiit", ["HIIT", "Tabata", "circuit training", "interval training", "high-intensity interval training", "highintensityintervaltraining"]],
  ["yoga", ["Yoga", "Power Yoga"]],
  ["pilates", ["Pilates", "Reformer Pilates"]],
  ["hiking", ["hiking", "hike", "mountain hiking", "trekking"]],
  ["stair-climbing", ["stair climbing", "stairclimbing", "stairclimbingmachine", "stair climbing machine", "StairMaster", "stair stepper"]],
  ["rowing", ["rowing", "row", "rowing machine", "rowingmachine", "indoor rowing"]],
  ["elliptical", ["elliptical", "elliptical trainer"]],
];

for (const [type, names] of aliases) {
  test(`${type}: recognizes display names and synced aliases`, () => {
    for (const name of names) {
      assert.equal(resolveWorkoutType(name).type, type, name);
    }
  });
}

test("unknown and ambiguous sports stay neutral rather than guessing from substrings", () => {
  for (const name of [null, undefined, "", "workout", "OTHER", "water polo", "water aerobics",
    "pool", "surfing", "mountain", "trail", "climbing", "box jumps", "gymnastics",
    "MMA", "martial arts", "stretching", "mindfulness", "runningman", "spinach"]) {
    const result = resolveWorkoutType(name);
    assert.equal(result.type, "other", String(name));
    assert.equal(result.label, "Workout");
    assert.equal(result.icon, "activity");
    assert.equal(result.asset, null);
  }
});

test("badge identity and large tile share accurate assets or a neutral icon", () => {
  const expected = [
    ["boxing", "Boxing", "activity", "boxing", "strength"],
    ["kickboxing", "Kickboxing", "activity", null, "strength"],
    ["walking", "Walking", "footprints", "sneaker", "running"],
    ["trail run", "Running", "footprints", "sneaker", "running"],
    ["mountain bike", "Cycling", "bike", "bicycle", "cycling"],
    ["strength", "Strength", "dumbbell", "dumbbell", "strength"],
    ["HIIT", "HIIT", "zap", null, "hiit"],
    ["hiking", "Hiking", "mountain", "mountain", "hiking"],
    ["pilates", "Pilates", "activity", null, "yoga"],
    ["rowing", "Rowing", "activity", null, "other"],
    ["elliptical", "Elliptical", "activity", null, "other"],
    ["stair climbing", "Stair Climbing", "activity", null, "other"],
  ] as const;
  for (const [name, label, icon, asset, category] of expected) {
    const result = resolveWorkoutType(name);
    assert.deepEqual(
      { label: result.label, icon: result.icon, asset: result.asset, category: result.category },
      { label, icon, asset, category },
      name,
    );
  }
});

test("normalizes case, whitespace, separators and native enum prefixes", () => {
  assert.equal(resolveWorkoutType("  EXERCISE_TYPE_RUNNING  ").type, "running");
  assert.equal(resolveWorkoutType("workout_type_mountain_biking").type, "cycling");
  assert.equal(resolveWorkoutType("SwimmingOpenWater").type, "swimming");
  assert.equal(resolveWorkoutType("  STRENGTH   TRAINING ").type, "strength");
});
