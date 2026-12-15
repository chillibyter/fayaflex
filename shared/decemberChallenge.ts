// Scope owner-approved December terms to the confirmed challenge, not all events.
export const DECEMBER_CHALLENGE_ID = "6a49aa50-e55e-4e2f-9994-16f27a87ac06";
// Owner-approved window (changed on 8 Dec 2026 from 1–21 December).
export const DECEMBER_START_DATE = "2026-12-15";
export const DECEMBER_END_DATE = "2027-01-02";
export const DECEMBER_DATES_MESSAGE = "The approved Summer Challenge rules require dates 15 December 2026 to 2 January 2027.";
export const DECEMBER_INDIVIDUAL_PRIZE_CENTS = 100000; // R1,000
export const DECEMBER_TEAM_PRIZE_CENTS = 200000; // R2,000
export function isDecemberChallenge(c: { id: string }): boolean {
  return c.id === DECEMBER_CHALLENGE_ID;
}
export const DECEMBER_VERIFICATION_CONFIRMATION =
  "By selecting Finalize results, I confirm that I checked the winning totals against supported health-source records and resolved discrepancies. Only registered team entrants with positive verified qualifying calories on at least one challenge day count toward the two-person team minimum or receive a team prize share. This locks the results; payouts remain manual.";

export const DECEMBER_RULES = [
  "The challenge runs from 15 December 2026 to 2 January 2027 inclusive in Africa/Johannesburg (SAST, UTC+02:00). New entries are accepted throughout the challenge, until activity submissions close at 00:00 SAST on 3 January 2027. Withdrawal and team changes close at 00:00 SAST on 15 December; an entry made after that is final, with the team chosen when entering.",
  "Each person enters individually and may choose one active team they belong to. From 15 December no one can be removed from or moved between registered team rosters; late entrants are added to the roster of the team they choose. Later team membership changes do not change that roster.",
  "Individuals rank by total qualifying active calories during the challenge. The highest eligible calorie total for each day is counted once, rather than adding overlapping device or workout totals. Every challenge day counts, including days before a late entrant joined. Only eligible versions submitted before the closing deadline count.",
  "Teams rank by average qualifying calories across ALL registered challenge entrants on their frozen roster, including zero scorers and late entrants from when they join. The denominator is not the team's current membership and is not reduced to prize-eligible participants.",
  "A team must have at least two participating members to qualify for a team prize. A participating member is a registered team entrant with positive, verified qualifying calories on at least one day from 15 December 2026 to 2 January 2027. Zero-scoring entrants count in the team average but do not count toward this minimum and do not receive a team prize share.",
  "Results remain provisional until winning totals have been checked against supported health-source records and discrepancies resolved. Winners are announced only after verification. The owner must confirm this check before finalizing; syncing alone is not independent verification.",
  "The individual winner receives R1,000 and the winning team receives R2,000. An eligible participant may win both the individual prize and a share of the team prize. The highest-ranked eligible team wins the team prize. Tied eligible winners split the applicable prize equally in whole cents; indivisible remainder cents are unallocated. Zero individual scores receive no prize.",
  "Each winning team's allocated prize is divided equally among its eligible participating members, in whole cents with any indivisible remainder unallocated. Payment is manual, within 14 calendar days after winners are confirmed and valid payment details have been received.",
  "Eligibility and scoring rules are published before entries open and will not change during the challenge. Finalization locks results. No automatic payouts are performed.",
];

/** Owner-supplied promo video used whenever members share the Summer Challenge. */
export const SUMMER_SHARE_MEDIA = {
  video: "/summer-challenge.mp4",
  poster: "/summer-challenge-poster.jpg",
  /** Landscape link-preview image (1200x630) made from the video. */
  image: "/summer-challenge-share.jpg",
  fileName: "FayaFlex-Summer-Challenge.mp4",
} as const;
export function shareVideoFor(c: { id: string }) {
  return isDecemberChallenge(c) ? SUMMER_SHARE_MEDIA : null;
}
