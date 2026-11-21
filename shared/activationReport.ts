import { z } from "zod";

const count = z.number().int().nonnegative();
export const activationReportSchema = z.object({
  asOf: z.string().datetime(),
  cohortFrom: z.string().datetime(),
  cohortTo: z.string().datetime(),
  observationHours: z.literal(24),
  source: z.literal("posthog"),
  counts: z.object({
    signups: count,
    connected: count,
    manual: count,
    connectedManual: count,
  }).refine(c => c.connected <= c.signups && c.manual <= c.signups &&
    c.connectedManual <= c.connected && c.connectedManual <= c.manual),
});
export type ActivationReport = z.infer<typeof activationReportSchema>;
