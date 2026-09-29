/* Fictional and internally consistent: isolated preview fixture, not account data. */
export const profileFixture = {
  user: {
    id: "sample-morgan",
    firstName: "Morgan",
    lastName: "Lee",
    email: "morgan.lee@example.com",
    avatarId: "runner",
    createdAt: "2025-03-12T12:00:00Z",
    townId: "sample-town",
    regionId: "sample-region",
    countryId: "sample-country",
    continentId: "sample-continent",
    routePrivacyDefault: "fuzzed",
    bmr: 1750,
  },
  stats: { currentStreak: 7, totalWorkouts: 42 },
  dashboard: { calories: 14250, steps: 98430, workouts: 18, rank: 12, totalActiveUsers: 245, percentile: 5 },
  unreadCount: 3,
  scopes: [
    { name: "Boulder", rank: 4, total: 32 },
    { name: "Colorado", rank: 12, total: 245 },
    { name: "United States", rank: 92, total: 2390 },
    { name: "North America", rank: 315, total: 7941 },
    { name: "Global", rank: 846, total: 18120 },
  ],
  teams: [
    { id: "sample-summit", name: "Summit Striders", rank: 3, memberCount: 8 },
    { id: "sample-pulse", name: "The Pulse Collective", rank: 2, memberCount: 5 },
  ],
  chart: [
    { date: "Week 1", calories: 2450 },
    { date: "Week 2", calories: 3100 },
    { date: "Week 3", calories: 2870 },
    { date: "Week 4", calories: 3650 },
  ],
  coach: {
    greeting: "You're building great momentum, Morgan!",
    workout: "Steady interval run",
    duration: "30 min",
    nutrition: "Refuel with protein after training.",
  },
  goals: {
    activityDescription: "Active",
    calories: { current: 430, target: 650 },
    steps: { current: 6340, target: 10000 },
    workout: { current: 1, target: 1 },
  },
  challenges: [
    { id: "sample-challenge-1", opponent: "Jamie", metric: "steps", durationDays: 7, status: "active", myScore: 32840, opponentScore: 30120 },
    { id: "sample-challenge-2", opponent: "Taylor", metric: "calories", durationDays: 14, status: "pending", myScore: 0, opponentScore: 0 },
  ],
} as const;

export const fitnessAvatars = [
  { id: "runner", row: 0, col: 0 }, { id: "weightlifter", row: 0, col: 1 },
  { id: "yoga", row: 0, col: 2 }, { id: "cyclist", row: 0, col: 3 },
  { id: "swimmer", row: 0, col: 4 }, { id: "basketball", row: 1, col: 0 },
  { id: "soccer", row: 1, col: 1 }, { id: "tennis", row: 1, col: 2 },
  { id: "stretching", row: 1, col: 3 }, { id: "squats", row: 1, col: 4 },
  { id: "fayaflex", row: 2, col: 0 }, { id: "trophy", row: 2, col: 1 },
  { id: "lightning", row: 2, col: 2 }, { id: "heartbeat", row: 2, col: 3 },
  { id: "target", row: 2, col: 4 }, { id: "climber", row: 3, col: 0 },
  { id: "dumbbell", row: 3, col: 1 }, { id: "running-shoe", row: 3, col: 2 },
  { id: "water-bottle", row: 3, col: 3 }, { id: "medal", row: 3, col: 4 },
  { id: "boxer", row: 4, col: 0 }, { id: "martial-arts", row: 4, col: 1 },
  { id: "hydration", row: 4, col: 2 }, { id: "stopwatch", row: 4, col: 3 },
  { id: "protein", row: 4, col: 4 },
] as const;