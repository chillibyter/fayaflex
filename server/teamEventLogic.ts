import type { TeamEvent } from "../shared/teamEvents";

export interface EventSource {
  key: string;
  value: number;
  teamId: string;
  actorId: string | null;
  kind: TeamEvent["kind"];
  title: string;
  detail: string;
  occurredAt: Date;
}
export interface Observation { value: number; revision: number }
export interface EventDecision {
  observation: Observation;
  event: (EventSource & { eventKey: string }) | null;
}

/** First collection establishes history, never announces old accomplishments.
 * Rank timestamps are observation times, not a claimed exact crossing time.
 */
export function decideTeamEvent(
  source: EventSource, previous: Observation | undefined, baseline: Date, now: Date, initializing: boolean,
): EventDecision {
  if (!Number.isSafeInteger(source.value) || source.value <= 0 ||
      !Number.isFinite(source.occurredAt.getTime())) throw new Error("Invalid event source");
  if (previous?.value === source.value) return { observation: previous, event: null };
  // A corrected personal best must not be celebrated again when it rebounds.
  if (source.kind === "personal_record" && previous && source.value <= previous.value) {
    return { observation: previous, event: null };
  }
  const observation = { value: source.value, revision: (previous?.revision ?? 0) + 1 };
  const eligibleTime = source.occurredAt >= baseline && source.occurredAt <= now;
  if (initializing || !eligibleTime || (source.kind === "rank_change" && !previous)) {
    return { observation, event: null };
  }
  const detail = source.kind === "rank_change" && previous
    ? `${source.detail} · Previously #${previous.value}, now #${source.value}. Observed standings change.`
    : source.detail;
  return { observation, event: {
    ...source, detail, eventKey: JSON.stringify([source.key, observation.revision]),
  } };
}
