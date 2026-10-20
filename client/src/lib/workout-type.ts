/** Presentation identity only: no React, assets, metric inference, or side effects. */
export type WorkoutCategory =
  | "running" | "cycling" | "swimming" | "strength"
  | "yoga" | "hiit" | "hiking" | "other";

export type WorkoutType =
  | "running" | "walking" | "cycling" | "swimming" | "boxing" | "kickboxing"
  | "strength" | "hiit" | "yoga" | "pilates" | "hiking"
  | "stair-climbing" | "rowing" | "elliptical" | "other";

export type WorkoutIcon = "activity" | "footprints" | "bike" | "waves"
  | "dumbbell" | "wind" | "zap" | "mountain";
export type WorkoutAsset = "sneaker" | "bicycle" | "boxing" | "dumbbell" | "mountain";

export interface ResolvedWorkoutType {
  readonly type: WorkoutType;
  /** Existing palette / metric family, not the displayed workout identity. */
  readonly category: WorkoutCategory;
  readonly label: string;
  readonly icon: WorkoutIcon;
  readonly asset: WorkoutAsset | null;
}

const TYPES: Record<WorkoutType, ResolvedWorkoutType> = {
  running: { type: "running", category: "running", label: "Running", icon: "footprints", asset: "sneaker" },
  walking: { type: "walking", category: "running", label: "Walking", icon: "footprints", asset: "sneaker" },
  cycling: { type: "cycling", category: "cycling", label: "Cycling", icon: "bike", asset: "bicycle" },
  swimming: { type: "swimming", category: "swimming", label: "Swimming", icon: "waves", asset: null },
  boxing: { type: "boxing", category: "strength", label: "Boxing", icon: "activity", asset: "boxing" },
  kickboxing: { type: "kickboxing", category: "strength", label: "Kickboxing", icon: "activity", asset: null },
  strength: { type: "strength", category: "strength", label: "Strength", icon: "dumbbell", asset: "dumbbell" },
  hiit: { type: "hiit", category: "hiit", label: "HIIT", icon: "zap", asset: null },
  yoga: { type: "yoga", category: "yoga", label: "Yoga", icon: "wind", asset: null },
  pilates: { type: "pilates", category: "yoga", label: "Pilates", icon: "activity", asset: null },
  hiking: { type: "hiking", category: "hiking", label: "Hiking", icon: "mountain", asset: "mountain" },
  "stair-climbing": { type: "stair-climbing", category: "other", label: "Stair Climbing", icon: "activity", asset: null },
  rowing: { type: "rowing", category: "other", label: "Rowing", icon: "activity", asset: null },
  elliptical: { type: "elliptical", category: "other", label: "Elliptical", icon: "activity", asset: null },
  other: { type: "other", category: "other", label: "Workout", icon: "activity", asset: null },
};

// Word boundaries prevent "boxing" matching "box jumps", "run" matching
// "runningman", and generic "water", "mountain", or "trail" guessing a sport.
// Specific activities precede training formats: "boxing circuit" is still boxing.
const RULES: ReadonlyArray<readonly [WorkoutType, RegExp]> = [
  ["kickboxing", /\bkick\s?boxing\b/],
  ["boxing", /\b(?:boxing|boxercise|shadow\s?boxing)\b/],
  ["cycling", /\b(?:cycl(?:e|es|ing)|bik(?:e|ing)|biking2|bicycl(?:e|ing)|spin(?:ning)?|ride|mtb|mountainbiking|roadbiking|bikingstationary)\b/],
  ["running", /\b(?:run(?:ning)?|jog(?:ging)?|treadmillrunning)\b|^treadmill$/],
  ["walking", /\b(?:walk(?:ing)?|racewalk(?:ing)?|race\s+walking)\b/],
  ["swimming", /\b(?:swim(?:ming)?|swimmingpool|swimmingopenwater|lap\s+swim(?:ming)?)\b/],
  ["hiking", /\b(?:hik(?:e|ing)|trek(?:king)?)\b/],
  ["stair-climbing", /\b(?:stair\s*(?:climb(?:ing)?|stepper|master)(?:machine)?|stairclimbingmachine|stepmill)\b/],
  ["rowing", /\b(?:row(?:ing)?|rowingmachine|erg(?:ometer)?)\b/],
  ["elliptical", /\belliptical\b/],
  ["pilates", /\bpilates\b/],
  ["yoga", /\byoga\b/],
  ["hiit", /\b(?:hiit|tabata|interval(?:s)?|circuit(?:s)?|high\s+intensity\s+interval\s+training|highintensityintervaltraining)\b/],
  ["strength", /\b(?:strength(?:training)?|weight\s*(?:lifting|training)|lift(?:ing)?|dumbbells?|barbells?|resistance(?:\s+training)?|cross\s?fit|calisthenics)\b/],
];

/** Accepts display names plus the Health Connect / Capacitor aliases we sync. */
export function resolveWorkoutType(raw: string | null | undefined): ResolvedWorkoutType {
  const name = (raw ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/^(?:workout|exercise)\s*type\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
  const type = RULES.find(([, pattern]) => pattern.test(name))?.[0] ?? "other";
  return TYPES[type];
}
