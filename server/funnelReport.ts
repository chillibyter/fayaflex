import { sql } from "drizzle-orm";
import { ReplitConnectors } from "@replit/connectors-sdk";
import type { Request, Response } from "express";
import { funnelReportSchema, type FunnelReport } from "../shared/funnelReport";

const DAY = 86400000;
export function completedWeeks(now: Date) {
  const local = new Date(now.getTime() + 2 * 3600000);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  const end = midnight - ((local.getUTCDay() + 6) % 7) * DAY - 2 * 3600000;
  return {
    current: { from: new Date(end - 7 * DAY).toISOString(), to: new Date(end).toISOString() },
    previous: { from: new Date(end - 14 * DAY).toISOString(), to: new Date(end - 7 * DAY).toISOString() },
  };
}

export function funnelDatabaseQuery(ownerId: string, asOf: Date) {
  const weeks = completedWeeks(asOf);
  return sql`
    WITH periods AS (
      SELECT 'current' AS period, ${weeks.current.from}::timestamptz AS start_at, ${weeks.current.to}::timestamptz AS end_at
      UNION ALL SELECT 'previous', ${weeks.previous.from}::timestamptz, ${weeks.previous.to}::timestamptz
    ), members AS (
      SELECT id, created_at FROM users WHERE is_platform_owner IS NOT TRUE AND id <> ${ownerId}
    ), positive AS (
      SELECT a.* FROM activities a JOIN members m ON a.user_id=m.id
      WHERE (a.calories>0 OR a.steps>0)
        AND a.date <= (${asOf.toISOString()}::timestamptz AT TIME ZONE 'Africa/Johannesburg')::date
    ), first_value AS (
      SELECT m.id, min(coalesce(a.updated_at,a.created_at)) AS evidence
      FROM members m JOIN positive a ON a.user_id=m.id
      WHERE a.date >= ((m.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'Africa/Johannesburg')::date
        AND coalesce(a.updated_at,a.created_at)>=m.created_at
      GROUP BY m.id
    )
    SELECT p.period,
      (SELECT count(*)::int FROM members m WHERE m.created_at >= p.start_at AT TIME ZONE 'UTC'
        AND m.created_at < p.end_at AT TIME ZONE 'UTC'
        AND m.created_at <= (${asOf.toISOString()}::timestamptz AT TIME ZONE 'UTC')-interval '24 hours') AS eligible,
      (SELECT count(*)::int FROM members m JOIN first_value f ON f.id=m.id
        WHERE m.created_at >= p.start_at AT TIME ZONE 'UTC' AND m.created_at < p.end_at AT TIME ZONE 'UTC'
        AND m.created_at <= (${asOf.toISOString()}::timestamptz AT TIME ZONE 'UTC')-interval '24 hours'
        AND f.evidence <= m.created_at+interval '24 hours') AS activated,
      (SELECT count(DISTINCT a.user_id)::int FROM positive a
        WHERE a.date >= (p.start_at AT TIME ZONE 'Africa/Johannesburg')::date
          AND a.date < (p.end_at AT TIME ZONE 'Africa/Johannesburg')::date) AS active,
      (SELECT count(DISTINCT e.user_id)::int FROM global_challenge_entries e JOIN members m ON e.user_id=m.id
        WHERE e.created_at >= p.start_at AT TIME ZONE 'UTC' AND e.created_at < p.end_at AT TIME ZONE 'UTC') AS entrants
    FROM periods p`;
}

export function syncQuery(asOf: Date) {
  const w = completedWeeks(asOf);
  return `SELECT if(timestamp >= toDateTime('${w.current.from}'), 'current', 'previous') AS period,
    countIf(event='sync_success' AND properties.outcome='data_synced') AS data_synced,
    countIf(event='sync_success' AND properties.outcome='no_new_data') AS no_new_data,
    countIf(event='sync_fail' AND properties.outcome='failed') AS failed
    FROM events WHERE timestamp >= toDateTime('${w.previous.from}') AND timestamp < toDateTime('${w.current.to}')
      AND event IN ('sync_success','sync_fail') AND properties.environment='production'
      AND properties.instrumentation_test=false AND properties.schema_version='pulse_v1'
    GROUP BY period`;
}
export async function loadSyncCounts(asOf: Date) {
  const response = await new ReplitConnectors().proxy("posthog", "/api/projects/757865/query/", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query: { kind: "HogQLQuery", query: syncQuery(asOf) } }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Sync analytics unavailable");
  const body = await response.json();
  if (body.error || body.hasMore || JSON.stringify(body.columns) !== JSON.stringify(["period", "data_synced", "no_new_data", "failed"]) || !Array.isArray(body.results))
    throw new Error("Invalid analytics response");
  return body.results;
}
const count = (n: unknown) => {
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0) throw new Error("Invalid count");
  return n;
};
export function buildFunnelReport(asOf: Date, rows: unknown, syncRows: unknown): FunnelReport {
  const report: FunnelReport = {
    asOf: asOf.toISOString(), timezone: "Africa/Johannesburg", weeks: completedWeeks(asOf),
    metrics: [], limitations: [
      "Weeks are Monday 00:00 to the following Monday 00:00 in South African time. The current partial week is excluded.",
      "Database metrics exclude platform owners. Historical counts can change after imports, edits, withdrawals or deletions.",
      "Activation is a conservative current-row estimate, not an immutable first-value ledger. Only signups with 24 hours of observation are eligible.",
      "Monthly active members means positive recorded calories or steps in the 30 days ending at the measured week's end, not app opens.",
      "Sync analytics describes observed anonymous-browser outcomes, not members, complete native coverage or calorie accuracy. Automatic outcomes may be throttled; unflagged tests or owner browsers may remain.",
    ],
  };
  const empty = { value: null };
  const add = (metric: FunnelReport["metrics"][number]) => report.metrics.push(metric);
  const dbData: Record<string, { eligible: number; activated: number; active: number; entrants: number }> = {};
  try {
    if (!Array.isArray(rows) || rows.length !== 2) throw new Error();
    for (const row of rows) {
      if (!["current", "previous"].includes(row.period) || dbData[row.period]) throw new Error();
      dbData[row.period] = { eligible: count(row.eligible), activated: count(row.activated), active: count(row.active), entrants: count(row.entrants) };
      if (row.activated > row.eligible) throw new Error();
    }
  } catch { for (const key of Object.keys(dbData)) delete dbData[key]; }
  const validDb = !!dbData.current && !!dbData.previous;
  for (const [id, label, field, detail] of [
    ["activation24h", "24-hour activation", "activated", "Estimate: positive recorded activity within 24 hours, using current row timestamps and mature signup cohorts."],
    ["activeMembers", "Weekly active members", "active", "Distinct non-owner members with positive recorded calories or steps during the week."],
    ["challengeEntrants", "Challenge entrants", "entrants", "Estimate: distinct non-owner members with entries still stored. Withdrawn or deleted entries cannot be reconstructed."],
  ] as const) {
    const values = (key: string) => {
      if (!validDb) return empty;
      const r = dbData[key];
      return id === "activation24h" ? { value: r.eligible ? 100 * r.activated / r.eligible : null, numerator: r.activated, denominator: r.eligible } : { value: r[field] };
    };
    add({ id, label, unit: id === "activation24h" ? "percent" : "members", source: "database",
      status: validDb ? id === "activeMembers" ? "measured" : "estimate" : "unavailable",
      detail: validDb ? detail : "Database counts unavailable; no values have been estimated.",
      current: values("current"), previous: values("previous") });
  }
  add({ id: "teamParticipation", label: "Team participation", unit: "percent", source: "database", status: "unavailable",
    detail: "Not reliably measurable yet: posts lack historical team attribution and manual-versus-automatic provenance; current memberships and reaction snapshots cannot reconstruct weekly participation. Anonymous PostHog identities are not substituted for members.",
    current: empty, previous: empty });
  const sync: Record<string, { value: number | null; numerator: number; denominator: number; dataSynced: number; noNewData: number; failed: number }> = {};
  let syncValid = true;
  try {
    if (!Array.isArray(syncRows)) throw new Error();
    for (const row of syncRows) {
      if (!Array.isArray(row) || row.length !== 4 || !["current", "previous"].includes(row[0]) || sync[row[0]]) throw new Error();
      const dataSynced = count(row[1]), noNewData = count(row[2]), failed = count(row[3]);
      const numerator = dataSynced + noNewData, denominator = numerator + failed;
      sync[row[0]] = { value: denominator ? 100 * numerator / denominator : null, numerator, denominator, dataSynced, noNewData, failed };
    }
    for (const key of ["current", "previous"]) sync[key] ??= { value: null, numerator: 0, denominator: 0, dataSynced: 0, noNewData: 0, failed: 0 };
  } catch { syncValid = false; }
  add({ id: "syncAcknowledgement", label: "Sync acknowledgement rate", unit: "percent", source: "posthog",
    status: syncValid ? "measured" : "unavailable",
    detail: syncValid ? "Observed successful outcomes / successful plus failed outcomes. No-data acknowledgements count as successful transport, not newly collected activity."
      : "PostHog unavailable or returned invalid data; no database estimate substituted.",
    current: syncValid ? sync.current : empty, previous: syncValid ? sync.previous : empty });
  const order = ["activation24h", "teamParticipation", "activeMembers", "syncAcknowledgement", "challengeEntrants"];
  report.metrics.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return funnelReportSchema.parse(report);
}

export function funnelHandler(isOwner: (id: string) => Promise<boolean>, load: () => Promise<FunnelReport>) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.user?.id) return res.status(401).json({ message: "Sign in required." });
    try {
      if (!await isOwner(req.user.id)) return res.status(403).json({ message: "Owner access required." });
      return res.json(await load());
    } catch { return res.status(503).json({ message: "Funnel report unavailable. No figures have been estimated." }); }
  };
}
