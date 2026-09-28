import { Router, type Express, type Request, type Response, type NextFunction } from "express";
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { ZodError } from "zod";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { globalChallenges, globalChallengeEntries, users, teams, teamMembers } from "../shared/schema";
import { registrationCutoffDate, type Challenge, type ChallengeResults, type GlobalChallengeDetails } from "../shared/globalChallenge";
import {
  ChallengeError, challengeInput, challengePatch, entryInput, endCutoff, phase,
  requireEntryOpen, requirePlatformOwner, isConfiguredPlatformOwner, scoreChallenge, splitPrize,
  validatePublish, globalChallengeRules,
} from "./globalChallengeLogic";

type Row = typeof globalChallenges.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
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
async function standings(tx: Tx, row: Row) {
  const entries = await tx.select().from(globalChallengeEntries).where(eq(globalChallengeEntries.challengeId, row.id));
  // A single statement gives current rows + revisions one MVCC snapshot while
  // sync transactions atomically archive old values and update current rows.
  const versions = await tx.execute(sql`
    SELECT a.id AS "activityId", a.user_id AS "userId", a.date::text AS date,
      a.calories, coalesce(a.updated_at, a.created_at) AS "effectiveAt"
    FROM activities a INNER JOIN global_challenge_entries e ON e.user_id = a.user_id
    WHERE e.challenge_id = ${row.id} AND a.date >= ${row.startDate}::date AND a.date <= ${row.endDate}::date
      AND coalesce(a.updated_at, a.created_at) < ${endCutoff(row.endDate)}
    UNION ALL
    SELECT r.activity_id AS "activityId", r.user_id AS "userId", r.date::text AS date,
      r.calories, r.effective_at AS "effectiveAt"
    FROM activity_score_revisions r INNER JOIN global_challenge_entries e ON e.user_id = r.user_id
    WHERE e.challenge_id = ${row.id} AND r.date >= ${row.startDate}::date AND r.date <= ${row.endDate}::date
      AND r.effective_at < ${endCutoff(row.endDate)}
  `);
  return scoreChallenge(entries, versions.rows.map((v: any) => ({
    ...v, effectiveAt: new Date(v.effectiveAt),
  })), row.startDate, row.endDate);
}
async function details(tx: Tx, row: Row, userId: string): Promise<GlobalChallengeDetails> {
  const [entry] = await tx.select().from(globalChallengeEntries).where(and(
    eq(globalChallengeEntries.challengeId, row.id), eq(globalChallengeEntries.userId, userId),
  ));
  const scores = row.results ?? await standings(tx, row);
  return { challenge: serialize(row), entry: entry ? { userId: entry.userId, teamId: entry.teamId } : null,
    individuals: scores.individuals, teams: scores.teams, entriesCount: scores.entriesCount, rules: globalChallengeRules(row) };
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
      return details(tx, row, user.id);
    });
    res.json(result);
  }));

  const mutate = (action: "edit" | "publish" | "cancel" | "delete" | "enter" | "leave" | "finalize") =>
    wrap(async (req, res) => {
      const result = await db.transaction(async tx => {
        const user = await identity(req, tx);
        if (action !== "enter" && action !== "leave") requirePlatformOwner(user.isPlatformOwner);
        // Every entry/config/status mutation locks the same parent row.
        const [row] = await tx.select().from(globalChallenges).where(eq(globalChallenges.id, req.params.id)).for("update");
        if (!row) throw new ChallengeError(404, "Challenge not found");
        const where = eq(globalChallenges.id, row.id);
        if (action === "enter" || action === "leave") {
          requireEntryOpen(row);
          const entryWhere = and(eq(globalChallengeEntries.challengeId, row.id), eq(globalChallengeEntries.userId, user.id));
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
          return details(tx, row, user.id);
        }
        if (action === "delete") {
          if (row.status !== "draft") throw new ChallengeError(409, "Only drafts can be deleted");
          await tx.delete(globalChallenges).where(where);
          return { deleted: true };
        }
        if (action === "finalize") {
          if (row.status === "finalized") return { challenge: serialize(row), results: row.results };
          if (phase(row) !== "ended") throw new ChallengeError(409, "Only an ended published challenge can be finalized");
          const scores = await standings(tx, row);
          const finalizedAt = new Date();
          const results: ChallengeResults = {
            ...scores, finalizedAt: finalizedAt.toISOString(),
            individualPrize: splitPrize(scores.individuals.filter(v => v.rank === 1 && v.calories > 0).map(v => v.userId), row.individualPrizeCents),
            teamPrize: splitPrize(scores.teams.filter(v => v.rank === 1 && v.calories > 0).map(v => v.teamId), row.teamPrizeCents),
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
  router.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof ZodError) { res.status(400).json({ message: error.issues.map(i => i.message).join("; ") }); return; }
    if (error instanceof ChallengeError) { res.status(error.status).json({ message: error.message }); return; }
    console.error("Global challenge request failed", error);
    res.status(500).json({ message: "Unable to complete global challenge request" });
  });
  app.use("/api/global-challenges", router);
}