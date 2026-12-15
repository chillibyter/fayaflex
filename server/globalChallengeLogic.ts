import { z } from "zod";
import { DECEMBER_RULES, isDecemberChallenge } from "../shared/decemberChallenge";
import { challengeEntryCutoff, challengeJoinCutoff, registrationCutoffDate, type ChallengePhase, type ChallengeStatus, type IndividualStanding, type TeamStanding, type PrizeSplit, type PrizeEligibility } from "../shared/globalChallenge";

export class ChallengeError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export function requirePlatformOwner(owner: boolean | undefined) {
  if (owner !== true) throw new ChallengeError(403, "Only the platform owner can manage global challenges");
}
// Provision independently per environment; never infer privileges from email.
export function isConfiguredPlatformOwner(userId: string, configuredId = process.env.FAYAFLEX_OWNER_USER_ID): boolean {
  return Boolean(userId && configuredId?.trim() && userId === configuredId.trim());
}
export function isDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "2000-01-01" || value > "2100-12-31") return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
const dateSchema = z.string().refine(isDate, "Use a valid YYYY-MM-DD date (2000–2100)");
export const challengeFields = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(10000),
  startDate: dateSchema,
  endDate: dateSchema,
  teamPrizeCents: z.number().int().min(0).max(2147483647),
  individualPrizeCents: z.number().int().min(0).max(2147483647),
}).strict();
export const challengeInput = challengeFields.refine(v => v.endDate >= v.startDate, "End date must be on or after start date");
export const challengePatch = challengeFields.partial().strict();
export const entryInput = z.object({ teamId: z.string().min(1).max(100).nullable().optional() }).strict();
export const activityReviewInput = z.object({
  activityId: z.string().min(1).max(255),
  effectiveAt: z.string().datetime({ offset: true }),
  approved: z.boolean(),
}).strict();
export function startInstant(date: string) { return new Date(`${date}T00:00:00+02:00`); }
export function endCutoff(date: string) { return new Date(startInstant(date).getTime() + 86400000); }
export function sastToday(now = new Date()) { return new Date(now.getTime() + 7200000).toISOString().slice(0, 10); }
export function phase(c: { status: ChallengeStatus; startDate: string; endDate: string }, now = new Date()): ChallengePhase {
  if (c.status !== "published") return c.status;
  if (now < startInstant(c.startDate)) return "upcoming";
  return now < endCutoff(c.endDate) ? "active" : "ended";
}
export function requireEntryOpen(c: { id: string; status: ChallengeStatus; startDate: string; endDate: string }, now = new Date()) {
  if (c.status !== "published" || now >= challengeEntryCutoff(c))
    throw new ChallengeError(409, "Withdrawal and team changes are closed for this challenge");
}
export function requireJoinOpen(c: { status: ChallengeStatus; endDate: string }, now = new Date()) {
  if (c.status !== "published" || now >= challengeJoinCutoff(c))
    throw new ChallengeError(409, "Entries are closed for this challenge");
}
export function validatePublish(c: z.infer<typeof challengeInput>, now = new Date()) {
  challengeInput.parse(c);
  if (c.teamPrizeCents <= 0 || c.individualPrizeCents <= 0) throw new ChallengeError(400, "Both prizes must be positive integer cents to publish");
  if (startInstant(c.startDate) <= now) throw new ChallengeError(409, "Publish before the start date");
}
export interface ScoreVersion { activityId: string; userId: string; date: string; calories: number; effectiveAt: Date; supersededAt?: Date; source?: string | null; attachmentUrl?: string | null }
export interface ScoreEntry { userId: string; teamId: string | null; userName: string; teamName: string | null }
const knownDeviceSources = new Set(["apple_health", "android_health", "huawei_health", "garmin_connect"]);
export function needsActivityReview(source: string | null | undefined) {
  return !source || !knownDeviceSources.has(source);
}
export function eligibleVersions(versions: ScoreVersion[], startDate: string, endDate: string, now = new Date()) {
  const cutoff = endCutoff(endDate);
  const today = sastToday(now);
  const latest = new Map<string, ScoreVersion>();
  for (const v of versions) {
    if (!isDate(v.date) || v.date < startDate || v.date > endDate || v.date > today ||
      !Number.isSafeInteger(v.calories) || v.calories < 0 ||
      !Number.isFinite(v.effectiveAt.getTime()) || v.effectiveAt >= cutoff || v.effectiveAt > now) continue;
    // Revisions represent the interval [effectiveAt, supersededAt). Select the
    // last pre-deadline version, never an edited current value from after it.
    const old = latest.get(v.activityId);
    if (!old || old.effectiveAt < v.effectiveAt) latest.set(v.activityId, v);
  }
  return Array.from(latest.values());
}
export function prizeEligibility(entries: ScoreEntry[], versions: ScoreVersion[], approvedVersions: ReadonlySet<string>, startDate: string, endDate: string, now = new Date()): PrizeEligibility {
  const entrants = new Set(entries.map(e => e.userId));
  const qualifying = new Set<string>();
  for (const v of eligibleVersions(versions, startDate, endDate, now)) {
    if (entrants.has(v.userId) && v.calories > 0 &&
      (!needsActivityReview(v.source) || approvedVersions.has(`${v.activityId}|${v.effectiveAt.toISOString()}`)))
      qualifying.add(v.userId);
  }
  return { requiredMembers: 0, qualifyingMembers: qualifying.size, eligible: true };
}
export function requirePrizeEligibility(eligibility: PrizeEligibility) {
  if (!eligibility.eligible) throw new ChallengeError(409,
    `Cannot finalize: ${eligibility.qualifyingMembers} of ${eligibility.requiredMembers} required registered members have eligible workouts. Review manual workouts before finalizing.`);
}
export function scoreChallenge(entries: ScoreEntry[], versions: ScoreVersion[], startDate: string, endDate: string, now = new Date()) {
  const latest = eligibleVersions(versions, startDate, endDate, now);
  const daily = new Map<string, Map<string, number>>();
  for (const v of latest) {
    const days = daily.get(v.userId) ?? new Map<string, number>();
    days.set(v.date, Math.max(days.get(v.date) ?? 0, v.calories));
    daily.set(v.userId, days);
  }
  const individuals: IndividualStanding[] = entries.map(e => ({
    userId: e.userId, name: e.userName,
    calories: Array.from(daily.get(e.userId)?.values() ?? []).reduce((a, b) => a + b, 0), rank: 0,
  }));
  individuals.sort((a, b) => b.calories - a.calories || a.userId.localeCompare(b.userId));
  individuals.forEach((v, i) => { v.rank = i && individuals[i - 1].calories === v.calories ? individuals[i - 1].rank : i + 1; });
  const scores = new Map(individuals.map(v => [v.userId, v.calories]));
  const groups = new Map<string, TeamStanding>();
  for (const e of entries) if (e.teamId) {
    const t = groups.get(e.teamId) ?? { teamId: e.teamId, name: e.teamName ?? "Deleted team", memberCount: 0, calories: 0, averageCalories: 0, rank: 0 };
    t.memberCount++;
    t.calories += scores.get(e.userId) ?? 0;
    t.averageCalories = t.calories / t.memberCount;
    groups.set(e.teamId, t);
  }
  // Cross-multiply using integers to make mathematically equal averages tie.
  const compare = (a: TeamStanding, b: TeamStanding) => {
    const d = BigInt(b.calories) * BigInt(a.memberCount) - BigInt(a.calories) * BigInt(b.memberCount);
    return d > BigInt(0) ? 1 : d < BigInt(0) ? -1 : 0;
  };
  const teams = Array.from(groups.values()).sort((a, b) => compare(a, b) || a.teamId.localeCompare(b.teamId));
  teams.forEach((v, i) => { v.rank = i && compare(teams[i - 1], v) === 0 ? teams[i - 1].rank : i + 1; });
  return { individuals, teams, entriesCount: entries.length };
}
export function splitPrize(winnerIds: string[], prizeCents: number): PrizeSplit {
  const shareCents = winnerIds.length ? Math.floor(prizeCents / winnerIds.length) : 0;
  return { winnerIds, prizeCents, shareCents, remainderCents: prizeCents - shareCents * winnerIds.length };
}
export function globalChallengeRules(c: { id: string; startDate: string; endDate: string }): string[] {
  if (isDecemberChallenge(c)) return [...DECEMBER_RULES];
  return [
  registrationCutoffDate(c)
    ? "Dates are inclusive in Africa/Johannesburg (SAST, UTC+02:00). For the 1–14 October 2026 challenge, entry, withdrawal and team choice are allowed through 6 October; they freeze at 00:00 on 7 October SAST. Submissions close at midnight immediately after 14 October."
    : "Dates are inclusive in Africa/Johannesburg (SAST, UTC+02:00). New entries are accepted until submissions close at midnight immediately after the end date. Withdrawal and team choice freeze at midnight on the start date; an entry made after that is final, with the team chosen when entering.",
  "Each person enters individually and may choose one active team they currently belong to. Leaving a team later does not change a registered entry.",
  "Individual scores sum the maximum calories per date, not the sum across devices or workouts. Once entered, all eligible challenge days count, including days before entry. Only challenge dates up to today in SAST and versions submitted before the closing deadline count. Invalid or negative calories do not count.",
  "Teams rank by average calories across ALL registered team entrants, including members with zero calories, not all members of the underlying team. Entrants cannot be removed from the denominator after the start date; late entrants are added to their chosen team's denominator when they join.",
  "Scores are provisional until the platform owner reviews and finalizes them. Manual entries are permitted; their scores are not guaranteed anti-cheat verification.",
  "Ties share the same rank. First-place ties split each prize equally in whole cents; any indivisible remainder is unallocated. Zero scores receive no prize. Team prizes are awarded to winning teams, not automatically distributed to members.",
  "Finalization locks the results. No automatic payouts are performed. Activity revisions preserve pre-deadline values when later health syncs update them. Edits made before revision tracking was deployed cannot be reconstructed.",
  ...(registrationCutoffDate(c) ? ["There is no minimum participant requirement for the prizes. Scores, team averages, positive-score winner requirements, prize splits and owner finalization remain unchanged."] : []),
  ];
}