import type { Challenge, GlobalChallengeDetails } from "@shared/globalChallenge";

export type HeroPhase = "active" | "upcoming" | "ended" | "finalized";
const DAY = 86_400_000;

/** Date-only challenge boundaries are SAST, not the device's local timezone.
 * The end date is inclusive: expiry is the following midnight in SAST. */
export function challengeWindow(challenge: Pick<Challenge, "startDate" | "endDate">) {
  return {
    start: Date.parse(`${challenge.startDate}T00:00:00+02:00`),
    end: Date.parse(`${challenge.endDate}T00:00:00+02:00`) + DAY,
  };
}

export function heroPhase(challenge: Challenge, now: number): HeroPhase | null {
  if (challenge.status !== "published" && challenge.status !== "finalized") return null;
  const { start, end } = challengeWindow(challenge);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  if (challenge.status === "finalized") return "finalized";
  return now < start ? "upcoming" : now < end ? "active" : "ended";
}

/** Active: earliest start; upcoming: nearest start; past: latest end.
 * IDs break ties independently of API order and locale. Never mutate query data. */
export function selectHeroChallenge(challenges: readonly Challenge[], now: number): Challenge | null {
  const priority = { active: 0, upcoming: 1, ended: 2, finalized: 2 };
  const candidates = challenges.flatMap(challenge => {
    const phase = heroPhase(challenge, now);
    return phase ? [{ challenge, phase, ...challengeWindow(challenge) }] : [];
  });
  candidates.sort((a, b) => priority[a.phase] - priority[b.phase]
    || (priority[a.phase] === 2 ? b.end - a.end : a.start - b.start)
    || (a.challenge.id < b.challenge.id ? -1 : a.challenge.id > b.challenge.id ? 1 : 0));
  return candidates[0]?.challenge ?? null;
}

export function heroCountdown(challenge: Challenge, now: number): { label: string; value: string } {
  const phase = heroPhase(challenge, now);
  if (phase === "finalized") return { label: "Results", value: "Final" };
  if (phase === "ended") return { label: "Results", value: "Awaiting results" };
  if (!phase) return { label: "Time", value: "Unavailable" };
  const { start, end } = challengeWindow(challenge);
  const minutes = Math.max(1, Math.ceil(((phase === "upcoming" ? start : end) - now) / 60_000));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor(minutes % 1440 / 60);
  const remainingMinutes = minutes % 60;
  return {
    label: phase === "upcoming" ? "Starts in" : "Time left",
    value: days ? `${days}d ${hours}h` : hours ? `${hours}h ${remainingMinutes}m` : `${remainingMinutes}m`,
  };
}

export type HeroSnapshot = {
  rank: string;
  team: string;
  explanation: string;
};

/** Only the registered entry determines team identity; never current membership.
 * A finalized challenge can ONLY read its frozen results, never live arrays. */
export function heroSnapshot(detail: GlobalChallengeDetails, userId: string, now: number): HeroSnapshot {
  if (detail.entry && detail.entry.userId !== userId) {
    return { rank: "Unavailable", team: "Unavailable", explanation: "Your entry could not be verified." };
  }
  const finalized = heroPhase(detail.challenge, now) === "finalized";
  const source = finalized ? detail.challenge.results : detail;
  const entry = detail.entry;
  const team = !entry ? "Not entered" : entry.teamId === null ? "Solo entry"
    : source?.teams?.find(row => row.teamId === entry.teamId)?.name || "Unavailable";
  const rank = source?.individuals?.find(row => row.userId === userId)?.rank;
  const actualRank = typeof rank === "number" && Number.isSafeInteger(rank) && rank > 0 ? `#${rank}` : "Unavailable";
  const phase = heroPhase(detail.challenge, now);
  return {
    rank: !entry ? "Not entered" : phase === "upcoming" ? "Not started" : actualRank,
    team,
    explanation: finalized
      ? source ? "Frozen final results. Only verified recorded activity counts." : "Final results are unavailable. No live standings are shown."
      : phase === "ended" ? "Standings are provisional while results await review."
      : !entry ? "You haven’t entered this challenge. View details and entry availability."
      : phase === "upcoming" ? "Your entry is registered. Scoring starts with the challenge."
      : "Provisional standings from eligible recorded activity. Scores may change after review.",
  };
}
