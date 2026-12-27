import { useId } from "react";
import { ChartNoAxesColumn, ChevronRight, Layers, Trophy } from "lucide-react";
import { Link } from "wouter";
import { challengeJoinCutoff } from "@shared/globalChallenge";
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
      <h2 className="ff-challenge__title ff-challenge__notice" role={failed ? "alert" : undefined} id={titleId}>
        {failed ? "Challenge unavailable" : "No published challenges right now"}
      </h2>
      <div className="ff-challenge__actions">
        {failed && <button type="button" className="ff-challenge__cta" onClick={props.onRetry}>Try again</button>}
        <Link state={{ challengeSource: "home" }} className="ff-challenge__cta" href="/global-challenges">Browse challenges <span aria-hidden="true">→</span></Link>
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
  const path = `/global-challenges/${encodeURIComponent(challenge.id)}`;
  return <section className="ff-challenge" aria-labelledby={titleId} data-testid="challenge-hero">
    <Link state={{ challengeSource: "home" }} href={path} className="ff-challenge__summary" aria-label={`View challenge: ${challenge.title}`} aria-describedby={`${titleId}-info ${titleId}-extra`}>
      <span className="ff-challenge__icon"><Trophy size={20} aria-hidden="true" /></span>
      <div className="ff-challenge__body">
        <h2 className="ff-challenge__title" id={titleId}>{challenge.title}</h2>
        <div className="ff-challenge__meta" id={`${titleId}-info`}>
          <span>{status}</span>
          {(phase === "active" || phase === "upcoming") && <span>
            {phase === "active" ? <><span className="ff-challenge__sr">Time left: </span><span data-testid="challenge-hero-clock">{clock.value}</span> left</> : <>Starts in <span data-testid="challenge-hero-clock">{clock.value}</span></>}
          </span>}
          {detail.entry && snapshot.rank.startsWith("#") && <strong><span className="ff-challenge__sr">Individual rank </span><span data-testid="challenge-hero-rank">{snapshot.rank}</span></strong>}
        </div>
        <span className="ff-challenge__sr" id={`${titleId}-extra`}>
          {!snapshot.rank.startsWith("#") && <span data-testid="challenge-hero-rank">{snapshot.rank}</span>}
          <span data-testid="challenge-hero-team">{snapshot.team}</span> {snapshot.explanation}
        </span>
      </div>
      <ChevronRight size={18} aria-hidden="true" />
    </Link>
    <div className="ff-challenge__actions">
      <Link state={{ challengeSource: "home" }} className="ff-challenge__cta" href="/global-challenges"><Layers size={16} aria-hidden="true" />All challenges</Link>
      {challenge.status === "published" && !detail.entry && now < challengeJoinCutoff(challenge).getTime() && (
        <Link state={{ challengeSource: "home" }} className="ff-challenge__cta" href={`${path}#join`}>Join</Link>
      )}
      <Link state={{ challengeSource: "home" }} className="ff-challenge__cta" href={`${path}#standings`}>
        <ChartNoAxesColumn size={17} aria-hidden="true" />{phase === "finalized" ? "View results" : "Leaderboard"}
      </Link>
    </div>
  </section>;
}

export default ChallengeHeroCard;
