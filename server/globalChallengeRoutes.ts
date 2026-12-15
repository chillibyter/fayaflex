import { Router, type Express, type Request, type Response, type NextFunction } from "express";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { DECEMBER_DATES_MESSAGE, DECEMBER_END_DATE, DECEMBER_INDIVIDUAL_PRIZE_CENTS, DECEMBER_START_DATE, DECEMBER_TEAM_PRIZE_CENTS, isDecemberChallenge } from "../shared/decemberChallenge";
import { decemberTeamWinners, requireDecemberVerification } from "./decemberChallengePrizes";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { globalChallenges, globalChallengeEntries, globalChallengeActivityReviews, users, teams, teamMembers } from "../shared/schema";
import { registrationCutoffDate, type Challenge, type ChallengeResults, type GlobalChallengeDetails, type ManualActivityReview } from "../shared/globalChallenge";
import {
  ChallengeError, challengeInput, challengePatch, entryInput, activityReviewInput, eligibleVersions, needsActivityReview, prizeEligibility, requirePrizeEligibility, endCutoff, phase,
  requireEntryOpen, requireJoinOpen, requirePlatformOwner, isConfiguredPlatformOwner, scoreChallenge, splitPrize,
  validatePublish, globalChallengeRules,
} from "./globalChallengeLogic";

type Row = typeof globalChallenges.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
// The December challenge may only be saved or published with the owner-approved
// dates and prize amounts.
function requireDecemberTerms(c: { startDate?: string; endDate?: string; teamPrizeCents?: number; individualPrizeCents?: number }) {
  if (c.startDate !== DECEMBER_START_DATE || c.endDate !== DECEMBER_END_DATE)
    throw new ChallengeError(400, DECEMBER_DATES_MESSAGE);
  if (c.teamPrizeCents !== DECEMBER_TEAM_PRIZE_CENTS || c.individualPrizeCents !== DECEMBER_INDIVIDUAL_PRIZE_CENTS)
    throw new ChallengeError(400, "The approved December prizes are R1,000 for the individual winner and R2,000 for the winning team.");
}

function serialize(row: Row): Challenge {
  return {
    ...row, registrationCutoffDate: registrationCutoffDate(row), timezone: "Africa/Johannesburg", phase: phase(row),
    createdAt: row.createdAt.toISOString(), finalizedAt: row.finalizedAt?.toISOString() ?? null,
    results: row.results ?? undefined,
  };
}
async function identity(req: Request, tx: Tx | typeof db = db) {
  const id = req.user?.id;
  if (!id) throw new ChallengeError(401, "Authentication required");
  const [user] = await tx.select().from(users).where(eq(users.id, id));
  if (!user) throw new ChallengeError(401, "User no longer exists");
  return { ...user, isPlatformOwner: user.isPlatformOwner || isConfiguredPlatformOwner(user.id) };
}
function fields(row: Row) {
  return { title: row.title, description: row.description, startDate: row.startDate, endDate: row.endDate,
    teamPrizeCents: row.teamPrizeCents, individualPrizeCents: row.individualPrizeCents };
}
export async function standings(tx: Tx, row: Row, now = new Date()) {
  const entries = await tx.select().from(globalChallengeEntries).where(eq(globalChallengeEntries.challengeId, row.id));
  // A single statement gives current rows + revisions one MVCC snapshot while
  // sync transactions atomically archive old values and update current rows.
  const versions = await tx.execute(sql`
    SELECT a.id AS "activityId", a.user_id AS "userId", a.date::text AS date,
      a.calories, a.source, a.attachment_url AS "attachmentUrl", coalesce(a.updated_at, a.created_at) AS "effectiveAt"
    FROM activities a INNER JOIN global_challenge_entries e ON e.user_id = a.user_id
    WHERE e.challenge_id = ${row.id} AND a.date >= ${row.startDate}::date AND a.date <= ${row.endDate}::date
      AND coalesce(a.updated_at, a.created_at) < ${endCutoff(row.endDate)}
    UNION ALL
    SELECT r.activity_id AS "activityId", r.user_id AS "userId", r.date::text AS date,
      r.calories, r.source, r.attachment_url AS "attachmentUrl", r.effective_at AS "effectiveAt"
    FROM activity_score_revisions r INNER JOIN global_challenge_entries e ON e.user_id = r.user_id
    WHERE e.challenge_id = ${row.id} AND r.date >= ${row.startDate}::date AND r.date <= ${row.endDate}::date
      AND r.effective_at < ${endCutoff(row.endDate)}
  `);
  const history = versions.rows.map((v: any) => ({
    ...v, effectiveAt: new Date(v.effectiveAt),
  }));
  // Audit decisions are scoped to this challenge AND exact historical version.
  const approvals = registrationCutoffDate(row)
    ? await tx.select().from(globalChallengeActivityReviews).where(eq(globalChallengeActivityReviews.challengeId, row.id))
    : [];
  const approved = new Set(approvals.filter(a => a.approved).map(a => `${a.activityId}|${a.effectiveAt.toISOString()}`));
  const scores = scoreChallenge(entries, history, row.startDate, row.endDate, now);
  if (!registrationCutoffDate(row)) return { scores, manualReviews: [] as ManualActivityReview[] };
  const names = new Map(entries.map(e => [e.userId, e.userName]));
  const manualReviews: ManualActivityReview[] = eligibleVersions(history, row.startDate, row.endDate, now)
    .filter(v => names.has(v.userId) && v.calories > 0 && needsActivityReview(v.source))
    .map(v => ({
      activityId: v.activityId, effectiveAt: v.effectiveAt.toISOString(), userId: v.userId,
      userName: names.get(v.userId)!, date: v.date, calories: v.calories,
      source: v.source ?? null, attachmentUrl: v.attachmentUrl ?? null,
      approved: approved.has(`${v.activityId}|${v.effectiveAt.toISOString()}`),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.userName.localeCompare(b.userName) || a.activityId.localeCompare(b.activityId));
  return { scores, prizeEligibility: prizeEligibility(entries, history, approved, row.startDate, row.endDate, now), manualReviews };
}
async function details(tx: Tx, row: Row, userId: string, owner = false): Promise<GlobalChallengeDetails> {
  const [entry] = await tx.select().from(globalChallengeEntries).where(and(
    eq(globalChallengeEntries.challengeId, row.id), eq(globalChallengeEntries.userId, userId),
  ));
  const live = row.results ? null : await standings(tx, row);
  const scores = row.results ?? live!.scores;
  return { challenge: serialize(row), entry: entry ? { userId: entry.userId, teamId: entry.teamId } : null,
    individuals: scores.individuals, teams: scores.teams, entriesCount: scores.entriesCount, rules: globalChallengeRules(row),
    ...(registrationCutoffDate(row) ? { prizeEligibility: row.results?.prizeEligibility ?? live?.prizeEligibility } : {}),
    ...(owner && live && registrationCutoffDate(row) ? { manualReviews: live.manualReviews } : {}) };
}
const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => { void fn(req, res).catch(next); };

export function registerGlobalChallengeRoutes(app: Express) {
  const router = Router();
  router.use(isAuthenticated);
  router.get("/", wrap(async (req, res) => {
    const user = await identity(req);
    const challenges = await db.select().from(globalChallenges)
      .where(user.isPlatformOwner ? undefined : ne(globalChallenges.status, "draft"))
      .orderBy(desc(globalChallenges.createdAt));
    res.json({ challenges: challenges.map(serialize), canManage: user.isPlatformOwner, currentUserId: user.id });
  }));
  router.post("/", wrap(async (req, res) => {
    const user = await identity(req);
    requirePlatformOwner(user.isPlatformOwner);
    const input = challengeInput.parse(req.body);
    const [row] = await db.insert(globalChallenges).values({ ...input, createdBy: user.id }).returning();
    res.status(201).json({ challenge: serialize(row) });
  }));
  router.get("/:id", wrap(async (req, res) => {
    const result = await db.transaction(async tx => {
      const user = await identity(req, tx);
      const [row] = await tx.select().from(globalChallenges).where(eq(globalChallenges.id, req.params.id)).for("share");
      if (!row || (row.status === "draft" && !user.isPlatformOwner)) throw new ChallengeError(404, "Challenge not found");
      return details(tx, row, user.id, user.isPlatformOwner);
    });
    res.json(result);
  }));

  const mutate = (action: "edit" | "publish" | "cancel" | "delete" | "enter" | "leave" | "finalize" | "activity-review") =>
    wrap(async (req, res) => {
      const result = await db.transaction(async tx => {
        const user = await identity(req, tx);
        if (action !== "enter" && action !== "leave") requirePlatformOwner(user.isPlatformOwner);
        // Every entry/config/status mutation locks the same parent row.
        const [row] = await tx.select().from(globalChallenges).where(eq(globalChallenges.id, req.params.id)).for("update");
        if (!row) throw new ChallengeError(404, "Challenge not found");
        const where = eq(globalChallenges.id, row.id);
        if (action === "activity-review") {
          if (!registrationCutoffDate(row)) throw new ChallengeError(404, "Activity review is not available for this challenge");
          if (row.status === "finalized") throw new ChallengeError(409, "Finalized results cannot be reviewed");
          if (row.status !== "published") throw new ChallengeError(409, "Only published challenges can be reviewed");
          const input = activityReviewInput.parse(req.body);
          const versionDate = new Date(input.effectiveAt);
          const live = await standings(tx, row);
          const review = live.manualReviews.find(v => v.activityId === input.activityId && v.effectiveAt === versionDate.toISOString());
          if (!review) throw new ChallengeError(409, "This activity version is not currently eligible for review");
          await tx.insert(globalChallengeActivityReviews).values({
            challengeId: row.id, activityId: input.activityId, effectiveAt: versionDate,
            approved: input.approved, reviewedBy: user.id,
          }).onConflictDoUpdate({
            target: [globalChallengeActivityReviews.challengeId, globalChallengeActivityReviews.activityId, globalChallengeActivityReviews.effectiveAt],
            set: { approved: input.approved, reviewedBy: user.id, reviewedAt: new Date() },
          });
          return details(tx, row, user.id, true);
        }
        if (action === "enter" || action === "leave") {
          const entryWhere = and(eq(globalChallengeEntries.challengeId, row.id), eq(globalChallengeEntries.userId, user.id));
          // New entrants may join until the challenge ends; withdrawal and team
          // switches stay frozen from the start date so teams cannot drop low scorers.
          const [existingEntry] = await tx.select({ userId: globalChallengeEntries.userId })
            .from(globalChallengeEntries).where(entryWhere).for("update");
          if (action === "leave" || existingEntry) requireEntryOpen(row);
          else requireJoinOpen(row);
          if (action === "leave") {
            await tx.delete(globalChallengeEntries).where(entryWhere);
          } else {
            const { teamId = null } = entryInput.parse(req.body);
            let teamName: string | null = null;
            if (teamId) {
              const [membership] = await tx.select({ name: teams.name }).from(teamMembers)
                .innerJoin(teams, eq(teams.id, teamMembers.teamId))
                .where(and(eq(teamMembers.userId, user.id), eq(teams.id, teamId), eq(teams.status, "active")))
                .for("share");
              if (!membership) throw new ChallengeError(400, "Choose an active team you currently belong to");
              teamName = membership.name;
            }
            const userName = [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username;
            await tx.insert(globalChallengeEntries).values({
              challengeId: row.id, userId: user.id, teamId, teamName, userName,
            }).onConflictDoUpdate({
              target: [globalChallengeEntries.challengeId, globalChallengeEntries.userId],
              set: { teamId, teamName, userName },
            });
          }
          return details(tx, row, user.id, user.isPlatformOwner);
        }
        if (action === "delete") {
          if (row.status !== "draft") throw new ChallengeError(409, "Only drafts can be deleted");
          await tx.delete(globalChallenges).where(where);
          return { deleted: true };
        }
        if (action === "finalize") {
          if (row.status === "finalized") return { challenge: serialize(row), results: row.results };
          if (phase(row) !== "ended") throw new ChallengeError(409, "Only an ended published challenge can be finalized");
          if (isDecemberChallenge(row)) requireDecemberVerification(req.body);
          const { scores, prizeEligibility: eligibility } = await standings(tx, row);
          if (eligibility) requirePrizeEligibility(eligibility);
          const teamWinnerIds = isDecemberChallenge(row)
            ? decemberTeamWinners(await tx.select().from(globalChallengeEntries).where(eq(globalChallengeEntries.challengeId, row.id)), scores)
            : scores.teams.filter(v => v.rank === 1 && v.calories > 0).map(v => v.teamId);
          const finalizedAt = new Date();
          const results: ChallengeResults = {
            ...scores, finalizedAt: finalizedAt.toISOString(),
            ...(eligibility ? { prizeEligibility: eligibility } : {}),
            individualPrize: splitPrize(scores.individuals.filter(v => v.rank === 1 && v.calories > 0).map(v => v.userId), row.individualPrizeCents),
            teamPrize: splitPrize(teamWinnerIds, row.teamPrizeCents),
          };
          const [saved] = await tx.update(globalChallenges).set({ status: "finalized", finalizedAt, results }).where(where).returning();
          return { challenge: serialize(saved), results };
        }
        let changes: Partial<typeof globalChallenges.$inferInsert>;
        if (action === "cancel") {
          if (row.status === "finalized") throw new ChallengeError(409, "Finalized results cannot be cancelled");
          changes = { status: "cancelled" };
        } else if (action === "publish") {
          if (row.status !== "draft") throw new ChallengeError(409, "Only drafts can be published");
          if (isDecemberChallenge(row)) requireDecemberTerms(row);
          validatePublish(fields(row));
          changes = { status: "published" };
        } else {
          if (row.status !== "draft") {
            if (phase(row) !== "upcoming") throw new ChallengeError(409, "This challenge cannot be edited");
            const [entry] = await tx.select({ id: globalChallengeEntries.id }).from(globalChallengeEntries)
              .where(eq(globalChallengeEntries.challengeId, row.id)).limit(1);
            if (entry) throw new ChallengeError(409, "A published challenge with entries cannot be edited");
          }
          changes = challengeInput.parse({ ...fields(row), ...challengePatch.parse(req.body) });
          if (isDecemberChallenge(row)) requireDecemberTerms(changes);
          if (row.status === "published") validatePublish(changes as ReturnType<typeof fields>);
        }
        const [saved] = await tx.update(globalChallenges).set(changes).where(where).returning();
        return { challenge: serialize(saved) };
      });
      res.json(result);
    });
  router.patch("/:id", mutate("edit"));
  router.delete("/:id", mutate("delete"));
  router.post("/:id/publish", mutate("publish"));
  router.post("/:id/cancel", mutate("cancel"));
  router.post("/:id/enter", mutate("enter"));
  router.delete("/:id/enter", mutate("leave"));
  router.post("/:id/finalize", mutate("finalize"));
  router.post("/:id/activity-review", mutate("activity-review"));
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) { res.status(400).json({ message: error.issues.map(i => i.message).join("; ") }); return; }
    if (error instanceof ChallengeError) { res.status(error.status).json({ message: error.message }); return; }
    console.error("Global challenge request failed", error);
    res.status(500).json({ message: "Unable to complete global challenge request" });
  });
  app.use("/api/global-challenges", router);
}