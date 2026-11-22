import { useId } from "react";
import { Link } from "wouter";
import type { GlobalChallengeDetails } from "@shared/globalChallenge";
import { heroCountdown, heroPhase, heroSnapshot } from "@/lib/challenge-hero";
import "@/styles/pulse-challenge-hero.css";

export type ChallengeHeroCardProps =
  | { state: "ready"; detail: GlobalChallengeDetails; userId: string; now: number }
  | { state: "loading" }
  | { state: "error"; onRetry: () => void }
  | { state: "empty" };

/** Presentational, reusable Pulse hero. The connected wrapper owns all reads.
 * No entry mutations, guessed scoring gaps, or inferred team/rank data. */
export function ChallengeHeroCard(props: ChallengeHeroCardProps) {
  const titleId = useId();
  if (props.state === "loading") {
    return <section className="ff-challenge" aria-label="Loading challenge" aria-busy="true" data-testid="challenge-hero">
      <span className="ff-challenge__eyebrow" role="status">Loading challenge</span>
      <span className="ff-challenge__skeleton" aria-hidden="true" />
      <span className="ff-challenge__skeleton ff-challenge__skeleton--meta" aria-hidden="true" />
    </section>;
  }
  if (props.state !== "ready") {
    const failed = props.state === "error";
    return <section className="ff-challenge" aria-labelledby={titleId} data-testid="challenge-hero">
      <span className="ff-challenge__eyebrow">Global challenges</span>
      <h2 className="ff-challenge__title" id={titleId}>{failed ? "Challenge unavailable" : "Your next challenge awaits"}</h2>
      <p className="ff-challenge__gap" role={failed ? "alert" : undefined}>{failed
        ? "We couldn’t verify your challenge. Try again or browse challenges."
        : "No published challenges to show right now. Check back for the next one."}</p>
      <div className="ff-challenge__actions">
        {failed && <button type="button" className="ff-challenge__cta" onClick={props.onRetry}>Try again</button>}
        <Link className="ff-challenge__cta" href="/global-challenges">Browse challenges <span aria-hidden="true">→</span></Link>
      </div>
    </section>;
  }
  const { detail, userId, now } = props;
  const { challenge } = detail;
  const phase = heroPhase(challenge, now);
  const snapshot = heroSnapshot(detail, userId, now);
  const clock = heroCountdown(challenge, now);
  const status = phase === "active" ? "Live challenge" : phase === "upcoming" ? "Upcoming challenge"
    : phase === "finalized" ? "Final results" : "Awaiting results";
  return <section className="ff-challenge" aria-labelledby={titleId} data-testid="challenge-hero">
    <span className="ff-challenge__eyebrow">{status}</span>
    <h2 className="ff-challenge__title" id={titleId}>{challenge.title}</h2>
    <div className="ff-challenge__meta">
      <div><span className="ff-challenge__stat-label">Individual rank</span><span className="ff-challenge__stat-value" data-testid="challenge-hero-rank">{snapshot.rank}</span></div>
      <div><span className="ff-challenge__stat-label">{clock.label}</span><span className="ff-challenge__stat-value" data-testid="challenge-hero-clock">{clock.value}</span></div>
      <div><span className="ff-challenge__stat-label">Registered team</span><span className="ff-challenge__stat-value" data-testid="challenge-hero-team">{snapshot.team}</span></div>
    </div>
    <div className="ff-challenge__footer">
      <span className="ff-challenge__gap">{snapshot.explanation}</span>
      <Link className="ff-challenge__cta" href={`/global-challenges/${encodeURIComponent(challenge.id)}`}>
        {phase === "upcoming" || !detail.entry ? "View challenge" : phase === "finalized" ? "View results" : "View standings"} <span aria-hidden="true">→</span>
      </Link>
    </div>
  </section>;
}

export default ChallengeHeroCard;
