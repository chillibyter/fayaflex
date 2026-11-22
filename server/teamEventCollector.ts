import cron from "node-cron";
import { and, eq, gte, lte, sql } from "drizzle-orm";
import { db } from "./db";
import { globalChallenges, teamEventObservations, teamFeedEvents } from "../shared/schema";
import { standings } from "./globalChallengeRoutes";
import { sastToday } from "./globalChallengeLogic";
import { decideTeamEvent, type EventSource } from "./teamEventLogic";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const BASELINE = "collector:baseline";

export async function readTeamEventSources(tx: Tx, now: Date): Promise<EventSource[]> {
  const rows = await tx.execute(sql`
    SELECT 'join:' || m.id AS key, 1 AS value, m.team_id AS "teamId",
      m.user_id AS "actorId", 'join' AS kind, 'A member joined the team' AS title,
      t.name AS detail, m.joined_at AS "occurredAt"
    FROM team_members m JOIN teams t ON t.id = m.team_id
    WHERE t.status = 'active' AND m.joined_at IS NOT NULL AND m.joined_at <= ${now}
    UNION ALL
    SELECT 'record:' || p.id || ':' || m.team_id, p.value, m.team_id, p.user_id,
      'personal_record', 'A member set a personal record',
      replace(p.metric, '_', ' ') || ': ' || p.value::text, p.achieved_at
    FROM personal_bests p JOIN team_members m ON m.user_id = p.user_id
    JOIN teams t ON t.id = m.team_id
    WHERE t.status = 'active' AND p.value > 0 AND p.achieved_at <= ${now}
      AND m.joined_at <= p.achieved_at
      AND p.metric IN ('daily_calories', 'daily_steps', 'daily_score', 'monthly_score', 'streak')
    UNION ALL
    SELECT 'challenge:duel:' || c.id, 1, c.team_id, NULL,
      'challenge_start', 'A team challenge started', c.metric || ' challenge',
      greatest(c.responded_at, c.start_date::timestamp - interval '2 hours')
    FROM challenges c JOIN teams t ON t.id = c.team_id
    WHERE t.status = 'active' AND c.status IN ('active', 'completed')
      AND c.start_date <= ${sastToday(now)}::date AND c.responded_at <= ${now}
    UNION ALL
    SELECT DISTINCT 'challenge:global:' || c.id || ':' || e.team_id, 1, e.team_id, NULL,
      'challenge_start', 'A team challenge started', c.title,
      greatest(c.created_at, c.start_date::timestamp - interval '2 hours')
    FROM global_challenges c JOIN global_challenge_entries e ON e.challenge_id = c.id
    JOIN teams t ON t.id = e.team_id
    WHERE t.status = 'active' AND c.status IN ('published', 'finalized')
      AND c.start_date <= ${sastToday(now)}::date AND c.created_at <= ${now}
  `);
  const sources = (rows.rows as unknown as EventSource[]).map(row => ({
    ...row, occurredAt: new Date(row.occurredAt),
  }));
  const active = await tx.select().from(globalChallenges).where(and(
    eq(globalChallenges.status, "published"),
    lte(globalChallenges.startDate, sastToday(now)),
    gte(globalChallenges.endDate, sastToday(now)),
  ));
  const activeTeamRows = await tx.execute(sql`SELECT id FROM teams WHERE status = 'active'`);
  const activeTeams = new Set(activeTeamRows.rows.map(row => row.id as string));
  for (const challenge of active) {
    const { scores } = await standings(tx, challenge, now);
    for (const team of scores.teams) {
      if (!activeTeams.has(team.teamId)) continue;
      sources.push({
        key: `rank:${challenge.id}:${team.teamId}`, value: team.rank,
        teamId: team.teamId, actorId: null, kind: "rank_change",
        title: "Team standing changed", detail: challenge.title, occurredAt: now,
      });
    }
  }
  return sources;
}

/** One transaction serializes collectors across processes; event and observation
 * commit together. A failed read/write leaves the baseline untouched for retry.
 */
export async function collectTeamEventsInTransaction(
  tx: Tx, now: Date, readSources = readTeamEventSources,
) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(71818001)`);
  const observations = await tx.select().from(teamEventObservations);
  const previous = new Map(observations.map(row => [row.key, row]));
  const baseline = previous.get(BASELINE)?.observedAt ?? now;
  const sources = await readSources(tx, now);
  let inserted = 0;
  for (const source of sources) {
    const old = previous.get(source.key);
    const decision = decideTeamEvent(source, old, baseline, now, !previous.has(BASELINE));
    if (decision.event) {
      const event = decision.event;
      const result = await tx.insert(teamFeedEvents).values({
        eventKey: event.eventKey, teamId: event.teamId, actorId: event.actorId,
        kind: event.kind, title: event.title, detail: event.detail, occurredAt: event.occurredAt,
      }).onConflictDoNothing({ target: teamFeedEvents.eventKey }).returning({ id: teamFeedEvents.id });
      inserted += result.length;
    }
    if (!old || old.revision !== decision.observation.revision) {
      await tx.insert(teamEventObservations).values({
        key: source.key, ...decision.observation, observedAt: now,
      }).onConflictDoUpdate({ target: teamEventObservations.key,
        set: { ...decision.observation, observedAt: now } });
      previous.set(source.key, { key: source.key, ...decision.observation, observedAt: now });
    }
  }
  await tx.insert(teamEventObservations).values({
    key: BASELINE, value: 1, revision: 0, observedAt: baseline,
  }).onConflictDoNothing();
  return { inserted, observed: sources.length };
}

export async function collectTeamEvents(now = new Date()) {
  return db.transaction(tx => collectTeamEventsInTransaction(tx, now), { isolationLevel: "repeatable read" });
}

let started = false;
export function startTeamEventCollector() {
  if (started || process.env.NODE_ENV !== "production") return;
  started = true;
  // No pushes, no schema changes, and no generation on preview GET requests.
  cron.schedule("*/5 * * * *", () => {
    void collectTeamEvents().catch(() => console.error("[TeamEvents] Collection failed; will retry next cycle"));
  }, { timezone: "Africa/Johannesburg", noOverlap: true });
}
