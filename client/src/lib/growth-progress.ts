import { z } from "zod";

const count = z.number().int().nonnegative();
export const activationProgressSchema = z.object({
  hasMeaningfulActivity: z.boolean(),
  healthConnected: z.boolean(),
  teamJoined: z.boolean(),
  activeTeammates: count,
});
export type ActivationProgress = z.infer<typeof activationProgressSchema>;

export function activationState(progress: ActivationProgress | undefined, fresh: boolean) {
  const verified = fresh ? progress : undefined;
  return {
    activated: verified?.hasMeaningfulActivity === true,
    healthConnected: verified?.healthConnected === true,
    teamJoined: verified?.teamJoined === true,
    needsTeamParticipation: verified?.hasMeaningfulActivity === true && verified.activeTeammates === 0,
  };
}

export const growthOverviewSchema = z.object({
  asOf: z.string().refine(value => Number.isFinite(Date.parse(value))),
  timezone: z.literal("Africa/Johannesburg"),
  overview: z.object({
    accounts: count, withActivity: count, connected: count, active7: count,
    active30: count, prior30: count, returning30: count, firstValue24h: count,
    eligible24h: count, teams: count, soloTeams: count,
    posts30: count, likes30: count, comments30: count,
  }),
  weekly: z.array(z.object({ week: z.string(), members: count })),
  teamHealth: z.array(z.object({ teamId: z.string(), name: z.string(), members: count, activeMembers: count })),
  deliveries: z.array(z.object({ status: z.string(), count })),
  limitations: z.array(z.string()),
});
export type GrowthOverview = z.infer<typeof growthOverviewSchema>;

/** Never render a server response body, which may contain sensitive details. */
export class ProgressRequestError extends Error {
  status: number | undefined;
  constructor(error: unknown) {
    super("Progress could not be verified.");
    this.status = error instanceof Error ? Number(/^(\d{3}):/.exec(error.message)?.[1]) || undefined : undefined;
  }
}
