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
}
export interface Challenge {
  id: string;
  title: string;
  description: string;
  startDate: string;
  endDate: string;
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