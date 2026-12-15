export type ChallengeStatus = "draft" | "published" | "cancelled" | "finalized";
export type ChallengePhase = "draft" | "upcoming" | "active" | "ended" | "cancelled" | "finalized";
export interface IndividualStanding { userId: string; name: string; calories: number; rank: number }
export interface TeamStanding { teamId: string; name: string; memberCount: number; calories: number; averageCalories: number; rank: number }
export interface PrizeSplit {
  winnerIds: string[];
  prizeCents: number;
  shareCents: number;
  remainderCents: number;
}
export interface ChallengeResults {
  individuals: IndividualStanding[];
  teams: TeamStanding[];
  entriesCount: number;
  individualPrize: PrizeSplit;
  teamPrize: PrizeSplit;
  finalizedAt: string;
  prizeEligibility?: PrizeEligibility;
}
export interface PrizeEligibility { requiredMembers: number; qualifyingMembers: number; eligible: boolean }
export interface ManualActivityReview {
  activityId: string;
  effectiveAt: string;
  userId: string;
  userName: string;
  date: string;
  calories: number;
  source: string | null;
  attachmentUrl: string | null;
  approved: boolean;
}
export interface Challenge {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  // Computed response field, not a configurable or persisted challenge field.
  registrationCutoffDate: string | null;
  timezone: "Africa/Johannesburg";
  teamPrizeCents: number;
  individualPrizeCents: number;
  status: ChallengeStatus;
  phase: ChallengePhase;
  createdBy: string;
  createdAt: string;
  finalizedAt: string | null;
  results?: ChallengeResults;
}
export interface GlobalChallengeDetails {
  challenge: Challenge;
  entry: { userId: string; teamId: string | null } | null;
  individuals: IndividualStanding[];
  teams: TeamStanding[];
  entriesCount: number;
  rules: string[];
  prizeEligibility?: PrizeEligibility;
  manualReviews?: ManualActivityReview[];
}
export interface GlobalChallengesResponse { challenges: Challenge[]; canManage: boolean; currentUserId: string }
export interface GlobalChallengeInput {
  title: string;
  description: string;
  startDate: string;
  endDate: string;
  teamPrizeCents: number;
  individualPrizeCents: number;
}

// The verified, already-published October campaign is the sole late-entry exception.
// Identical dates on another challenge must retain the ordinary start-date cutoff.
export function registrationCutoffDate(challenge: Pick<Challenge, "id" | "startDate" | "endDate">): string | null {
  return challenge.id === "146c2824-b499-4d5c-bcb0-dde9a6d785db"
    && challenge.startDate === "2026-10-01" && challenge.endDate === "2026-10-14"
    ? "2026-10-07" : null;
}

// New entrants may join any time until activity submissions close: midnight
// SAST at the start of the day after the end date. Withdrawal and team changes
// still freeze at challengeEntryCutoff so teams cannot drop low scorers.
export function challengeJoinCutoff(challenge: Pick<Challenge, "endDate">): Date {
  return new Date(new Date(`${challenge.endDate}T00:00:00+02:00`).getTime() + 86400000);
}
/** The SAST calendar date (YYYY-MM-DD) on whose 00:00 new entries close. */
export function challengeJoinCutoffDate(challenge: Pick<Challenge, "endDate">): string {
  return new Date(challengeJoinCutoff(challenge).getTime() + 7200000).toISOString().slice(0, 10);
}

// Midnight at the beginning of the exclusive withdrawal/team-change cutoff date in SAST (UTC+02:00).
export function challengeEntryCutoff(challenge: Pick<Challenge, "id" | "startDate" | "endDate">): Date {
  return new Date(`${registrationCutoffDate(challenge) ?? challenge.startDate}T00:00:00+02:00`);
}