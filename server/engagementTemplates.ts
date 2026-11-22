type TeamActivity = { type: "teammateActivity"; teamId: string; teamName: string; key: string };
type CloseRank = { type: "closeRank"; challengeId: string; challengeName: string; gap: number; rank: number; key: string };
type Deadline = { type: "challengeDeadline"; challengeId: string; challengeName: string; minutes: number; key: string };
export type EngagementContext = TeamActivity | CloseRank | Deadline;

const activityTemplates = [
  { id: "team-progress", title: "Fresh activity in your team",
    body: (name: string) => `A teammate recorded activity today in ${name}. See your team's latest progress.` },
  { id: "team-update", title: "Your team has an update",
    body: (name: string) => `New activity was recorded today by a teammate in ${name}. Open your team to catch up.` },
  { id: "team-check-in", title: "A teammate checked in",
    body: (name: string) => `A teammate added activity today in ${name}. Take a look at your team's progress.` },
  { id: "team-latest", title: "See your team's latest activity",
    body: (name: string) => `${name} has a new activity update from a teammate today. View your team.` },
  { id: "team-contribution", title: "A new team contribution",
    body: (name: string) => `A teammate recorded activity today for ${name}. See how your team is doing.` },
  { id: "team-catch-up", title: "Catch up with your team",
    body: (name: string) => `There's a new activity update today from a teammate in ${name}. Open your team to see more.` },
] as const;
const gapTemplates = [
  { id: "rank-close", title: "A close challenge race",
    body: (c: CloseRank) => `You're ${c.gap} cal behind #${c.rank} in ${c.challengeName}. View the latest standings.` },
  { id: "rank-next", title: "The next position is close",
    body: (c: CloseRank) => `The gap to #${c.rank} is ${c.gap} cal in ${c.challengeName}. Check your challenge standings.` },
] as const;
const deadlineTemplates = [
  { id: "deadline-final", title: "Your challenge is ending",
    body: (c: Deadline) => `${c.challengeName} ends in about ${c.minutes} minutes. Check your final standings.` },
  { id: "deadline-time", title: "Time left in your challenge",
    body: (c: Deadline) => `About ${c.minutes} minutes remain in ${c.challengeName}. Open the challenge to review your progress.` },
] as const;

export const engagementTemplateIds = [
  ...activityTemplates.map(t => t.id), ...gapTemplates.map(t => t.id), ...deadlineTemplates.map(t => t.id),
];
/** Deterministic per source event: retries never create a new variant/key. */
export function templateIndex(key: string, length: number) {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
  return (hash >>> 0) % length;
}
export function buildEngagementNotification(context: EngagementContext) {
  if (!context.key.trim()) throw new Error("Missing engagement identity");
  if (context.type === "teammateActivity") {
    if (!context.teamId || !context.teamName.trim()) throw new Error("Missing team context");
    const template = activityTemplates[templateIndex(context.key, activityTemplates.length)];
    return { type: context.type, title: template.title, body: template.body(context.teamName),
      url: `/teams/${encodeURIComponent(context.teamId)}`,
      data: { engagementKey: context.key, templateId: template.id } };
  }
  if (!context.challengeId || !context.challengeName.trim()) throw new Error("Missing challenge context");
  const url = `/global-challenges/${encodeURIComponent(context.challengeId)}`;
  if (context.type === "closeRank") {
    if (!Number.isInteger(context.gap) || context.gap <= 0 || context.gap > 200 ||
        !Number.isInteger(context.rank) || context.rank < 1) throw new Error("Invalid rank gap");
    const template = gapTemplates[templateIndex(context.key, gapTemplates.length)];
    return { type: context.type, title: template.title, body: template.body(context), url,
      data: { engagementKey: context.key, templateId: template.id } };
  }
  if (!Number.isInteger(context.minutes) || context.minutes < 1 || context.minutes > 125) {
    throw new Error("Invalid deadline");
  }
  const template = deadlineTemplates[templateIndex(context.key, deadlineTemplates.length)];
  return { type: context.type, title: template.title, body: template.body(context), url,
    data: { engagementKey: context.key, templateId: template.id } };
}
