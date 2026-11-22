import type { Challenge, GlobalChallengeDetails } from "../../../shared/globalChallenge";

export const HERO_NOW = Date.parse("2026-10-07T10:00:00+02:00");
export const HERO_USER = "hero-member-a";
export function challenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: "published-challenge", title: "October recorded activity challenge",
    description: "Move together.", startDate: "2026-10-01", endDate: "2026-10-14",
    registrationCutoffDate: null, timezone: "Africa/Johannesburg",
    teamPrizeCents: 120000, individualPrizeCents: 35000,
    status: "published", phase: "active", createdBy: "owner",
    createdAt: "2026-09-01T12:00:00Z", finalizedAt: null, ...overrides,
  };
}
export function details(overrides: Partial<GlobalChallengeDetails> = {}): GlobalChallengeDetails {
  return {
    challenge: challenge(), entry: { userId: HERO_USER, teamId: "registered-team" },
    individuals: [{ userId: HERO_USER, name: "Lebo", calories: 1837, rank: 6 }],
    teams: [{ teamId: "registered-team", name: "Sea Point Striders", memberCount: 4, calories: 7103, averageCalories: 1775.75, rank: 3 }],
    entriesCount: 17, rules: [], ...overrides,
  };
}
