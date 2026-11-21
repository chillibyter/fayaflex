import type { Request, Response } from "express";
import { ReplitConnectors } from "@replit/connectors-sdk";
import { activationReportSchema, type ActivationReport } from "../shared/activationReport";

const DAY = 86_400_000;
const PROJECT_ID = 757865; // Connected FayaFlex PostHog project, verified via projects API.

/** A mature 30-day signup cohort, allowing every identity 24 hours to convert.
 * Never accept SQL, project identifiers or filters from the browser.
 */
export function activationQuery(asOf: Date) {
  const end = asOf.toISOString();
  const from = new Date(asOf.getTime() - 31 * DAY).toISOString();
  const to = new Date(asOf.getTime() - DAY).toISOString();
  return `
SELECT count() AS signups,
 countIf(arrayExists(t -> t >= signed AND t <= signed + INTERVAL 24 HOUR, health)) AS connected,
 countIf(arrayExists(t -> t >= signed AND t <= signed + INTERVAL 24 HOUR, activity)) AS manual,
 countIf(arrayExists(a -> a >= signed AND a <= signed + INTERVAL 24 HOUR
   AND arrayExists(h -> h >= signed AND h <= a, health), activity)) AS connected_manual
FROM (
 SELECT distinct_id, minIf(timestamp, event = 'signup') AS signed,
  groupArrayIf(timestamp, event = 'health_connect') AS health,
  groupArrayIf(timestamp, event = 'activity_logged' AND properties.source = 'manual') AS activity
 FROM events
 WHERE timestamp >= toDateTime('${from}') AND timestamp <= toDateTime('${end}')
  AND event IN ('signup', 'health_connect', 'activity_logged')
  AND properties.environment = 'production'
  AND properties.instrumentation_test = false
  AND properties.schema_version = 'pulse_v1'
 GROUP BY distinct_id
 HAVING countIf(event = 'signup') > 0 AND signed < toDateTime('${to}')
)`;
}

export function parseActivationResult(body: unknown, asOf: Date): ActivationReport {
  const result = body as { results?: unknown[][]; columns?: string[]; hasMore?: boolean; error?: unknown };
  const columns = ["signups", "connected", "manual", "connected_manual"];
  if (result?.error || result?.hasMore || !Array.isArray(result?.results) ||
      result.results.length !== 1 || !Array.isArray(result.columns) ||
      columns.some((name, index) => result.columns?.[index] !== name) ||
      result.results[0].length !== 4) {
    throw new Error("Invalid activation response");
  }
  const [signups, connected, manual, connectedManual] = result.results[0];
  return activationReportSchema.parse({
    asOf: asOf.toISOString(),
    cohortFrom: new Date(asOf.getTime() - 31 * DAY).toISOString(),
    cohortTo: new Date(asOf.getTime() - DAY).toISOString(),
    observationHours: 24, source: "posthog",
    counts: { signups, connected, manual, connectedManual },
  });
}

let cached: { expires: number; report: ActivationReport } | undefined;
let inFlight: Promise<ActivationReport> | undefined;
export async function loadActivationReport(): Promise<ActivationReport> {
  if (cached && cached.expires > Date.now()) return cached.report;
  if (inFlight) return inFlight;
  inFlight = (async () => {
    const asOf = new Date();
    const response = await new ReplitConnectors().proxy("posthog", `/api/projects/${PROJECT_ID}/query/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: { kind: "HogQLQuery", query: activationQuery(asOf) } }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error("Analytics unavailable");
    const report = parseActivationResult(await response.json(), asOf);
    cached = { expires: Date.now() + 300_000, report };
    return report;
  })();
  try { return await inFlight; } finally { inFlight = undefined; }
}

/** Authorization is rechecked before accessing even cached aggregate results. */
export function activationReportHandler(
  isOwner: (id: string) => Promise<boolean>,
  load = loadActivationReport,
) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.user?.id) return res.status(401).json({ message: "Sign in required." });
    try {
      if (!await isOwner(req.user.id)) return res.status(403).json({ message: "Owner access required." });
      return res.json(await load());
    } catch {
      return res.status(503).json({ message: "Activation report unavailable. No conversion figures have been estimated." });
    }
  };
}
