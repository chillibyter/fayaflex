import type { IndividualStanding, TeamStanding } from "../shared/globalChallenge";
import { ChallengeError, type ScoreEntry } from "./globalChallengeLogic";

export function requireDecemberVerification(body: unknown) {
  if (!body || typeof body !== "object" || !("healthSourcesVerified" in body) || body.healthSourcesVerified !== true)
    throw new ChallengeError(400, "Confirm that winning totals were checked against supported health-source records before finalizing.");
}

// Scoring and its frozen denominator remain unchanged. Only prize eligibility
// filters the ranked teams, after the owner's explicit verification attestation.
export function decemberTeamWinners(
  entries: Pick<ScoreEntry, "userId" | "teamId">[],
  scores: { individuals: IndividualStanding[]; teams: TeamStanding[] },
): string[] {
  const positive = new Set(scores.individuals.filter(v => v.calories > 0).map(v => v.userId));
  const participants = new Map<string, Set<string>>();
  for (const entry of entries) if (entry.teamId && positive.has(entry.userId)) {
    const members = participants.get(entry.teamId) ?? new Set<string>();
    members.add(entry.userId);
    participants.set(entry.teamId, members);
  }
  const eligible = scores.teams.filter(t => t.calories > 0 && (participants.get(t.teamId)?.size ?? 0) >= 2);
  const bestRank = Math.min(...eligible.map(t => t.rank));
  return eligible.filter(t => t.rank === bestRank).map(t => t.teamId);
}
