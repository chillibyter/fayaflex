import { z } from "zod";
const value = z.object({
  value: z.number().finite().nonnegative().nullable(),
  numerator: z.number().int().nonnegative().optional(),
  denominator: z.number().int().nonnegative().optional(),
  dataSynced: z.number().int().nonnegative().optional(),
  noNewData: z.number().int().nonnegative().optional(),
  failed: z.number().int().nonnegative().optional(),
});
export const funnelIds = ["activation24h", "teamParticipation", "activeMembers", "syncAcknowledgement", "challengeEntrants"] as const;
const windowSchema = z.object({ from: z.string().datetime(), to: z.string().datetime() });
export const funnelReportSchema = z.object({
  asOf: z.string().datetime(),
  timezone: z.literal("Africa/Johannesburg"),
  weeks: z.object({ current: windowSchema, previous: windowSchema }),
  metrics: z.array(z.object({
    id: z.enum(funnelIds), label: z.string(), unit: z.enum(["percent", "members"]),
    source: z.enum(["database", "posthog"]), status: z.enum(["measured", "estimate", "unavailable"]),
    detail: z.string(), current: value, previous: value,
  })).length(5).refine(rows => new Set(rows.map(row => row.id)).size === 5),
  limitations: z.array(z.string()),
}).superRefine((report, ctx) => {
  for (const metric of report.metrics) for (const reading of [metric.current, metric.previous]) {
    if ((metric.status === "unavailable" && reading.value !== null) ||
        (metric.unit === "percent" && reading.value !== null && reading.value > 100) ||
        (reading.denominator === 0 && reading.value !== null) ||
        (reading.numerator !== undefined && reading.denominator !== undefined && reading.numerator > reading.denominator)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Inconsistent metric reading" });
    }
  }
});
export type FunnelReport = z.infer<typeof funnelReportSchema>;
