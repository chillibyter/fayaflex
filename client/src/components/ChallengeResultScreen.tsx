import type { ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, ArrowRight, CalendarDays } from "lucide-react";
import type { ChallengeDetails } from "@/hooks/use-global-challenges";
import type { PrizeSplit } from "@shared/globalChallenge";
import { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";
import { PulseEventTrophyIcon } from "@/components/ui/pulse-event-icons";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ContributionPair from "@/components/ContributionPair";
import "@/styles/challenge-result.css";

const score = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 ? n.toLocaleString("en-GB") : "Unavailable";
const rank = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n > 0 ? `#${n}` : "Unavailable";
const name = (n: string | undefined, fallback: string) => n?.trim() || fallback;

/** Read-only ceremony. Only the locked snapshot may supply results or awards. */
export default function ChallengeResultScreen({ detail, userId, viewToggle, owner, retry, retrying, tab, onTabChange }: {
  detail: ChallengeDetails;
  userId: string;
  viewToggle?: ReactNode;
  owner?: ReactNode;
  retry: () => void;
  retrying: boolean;
  tab: string;
  onTabChange: (tab: string) => void;
}) {
  const { challenge } = detail;
  const raw = challenge.results;
  const validSplit = (split: PrizeSplit | undefined) => !!split && Array.isArray(split.winnerIds);
  const result = raw && Array.isArray(raw.individuals) && Array.isArray(raw.teams) &&
    validSplit(raw.teamPrize) && validSplit(raw.individualPrize) ? raw : null;
  const entry = detail.entry?.userId === userId ? detail.entry : null;
  const own = entry ? result?.individuals.find(row => row.userId === userId) : undefined;
  const ownTeam = entry?.teamId ? result?.teams.find(row => row.teamId === entry.teamId) : undefined;
  const window = `${formatChallengeDate(challenge.startDate)} through ${formatChallengeDate(challenge.endDate)} · SAST`;
  const awards = (kind: "teamPrize" | "individualPrize") => {
    if (!result) return null;
    const split = result[kind];
    const team = kind === "teamPrize";
    return <div className="cr-prize" data-testid={`result-${kind}`}>
      <h3>{team ? "Team prize" : "Individual prize"}</h3>
      <span className="cr-amount">{typeof split.prizeCents === "number" && Number.isFinite(split.prizeCents) && split.prizeCents >= 0 ? formatRand(split.prizeCents) : "Unavailable"}</span>
      {!split.winnerIds.length ? <p className="cr-muted">No eligible winner recorded. No prize was allocated.</p> : <>
        <ul aria-label={`${team ? "Team" : "Individual"} prize winners`}>{split.winnerIds.map((id, index) => <li key={id}>
          <strong>{team ? name(result.teams.find(row => row.teamId === id)?.name, `Winning team ${index + 1} (name unavailable)`) : name(result.individuals.find(row => row.userId === id)?.name, `Winning participant ${index + 1} (name unavailable)`)}</strong>
        </li>)}</ul>
        <p><strong>{typeof split.shareCents === "number" && Number.isFinite(split.shareCents) && split.shareCents >= 0 ? formatRand(split.shareCents) : "Share unavailable"}</strong> per winning {team ? "team, not per member" : "individual"}.</p>
        {split.winnerIds.length > 1 && <p className="cr-muted">Tied winners share the prize equally.</p>}
      </>}
      {typeof split.remainderCents === "number" && split.remainderCents > 0 && <p className="cr-muted">{formatRand(split.remainderCents)} rounding remainder.</p>}
    </div>;
  };
  return <div className="challenge-result" data-testid="challenge-result-screen"><div className="cr-wrap">
    <header className="cr-top"><Link href="/global-challenges" className="cr-brand"><img src="/fayaflex-logo.webp" alt="" />FayaFlex</Link><span className="cr-seal">Community challenge</span></header>
    {viewToggle}
    <Link href="/global-challenges" className="cr-link"><ArrowLeft size={15} aria-hidden="true" />All global challenges</Link>
    <section className="cr-hero" aria-labelledby="result-title">
      <PulseEventTrophyIcon className="cr-trophy" />
      <span className="cr-kicker">Challenge complete · Results finalized</span>
      <h1 id="result-title">Every effort.<br /><em>Part of the story.</em></h1>
      <p className="cr-sub"><strong>{challenge.title}</strong><br />A moment to celebrate the progress recorded together.</p>
      <p className="cr-window"><CalendarDays size={15} aria-hidden="true" />{window}</p>
      <p className="cr-sub">End date included. This challenge is closed.</p>
    </section>
    <div className="cr-layout"><div className="cr-main">
      {!result ? <section className="cr-card" id="standings" tabIndex={-1} data-testid="challenge-entry-journey" aria-labelledby="missing-result-title"><h2 id="missing-result-title">Final results unavailable</h2><p role="alert">The frozen result snapshot could not be loaded. Live standings are not a substitute for finalized results.</p><p role="status" className="cr-muted">Results are finalized. Entry, team changes and withdrawal are closed. {entry && "Your registered choice is locked."} Your history and entry have not been changed.</p><button type="button" className="cr-retry" disabled={retrying} onClick={retry}>{retrying ? "Retrying…" : "Retry final results"}</button></section> : <>
        <section className="cr-card cr-own" data-testid="challenge-entry-journey" aria-labelledby="own-result-title">
          <span className="cr-kicker">Your part in it</span><h2 id="own-result-title">{entry ? "Your final result" : "Cheering from the sidelines"}</h2>
          {entry ? <>
            <p>{entry.teamId ? <>You entered with {name(ownTeam?.name, "your registered team")}.</> : "You entered as an individual."} Your registered choice is locked.</p>
            <dl className="cr-metrics"><div><dt>Individual rank</dt><dd>{rank(own?.rank)}</dd></div><div><dt>Your eligible calories</dt><dd>{score(own?.calories)}</dd></div>{entry.teamId && <div><dt>Team rank</dt><dd>{rank(ownTeam?.rank)}</dd></div>}</dl>
            {!own && <p className="cr-note cr-muted">Your individual result is unavailable in the final snapshot. Missing scores are not zero.</p>}
            {result.individualPrize.winnerIds.includes(userId) && <p className="cr-note">You are a recorded individual prize winner. See the manual prize allocation.</p>}
            {entry.teamId && result.teamPrize.winnerIds.includes(entry.teamId) && <p className="cr-note">Your registered team is a recorded team prize winner. The allocation is per team, not per member.</p>}
          </> : <p>You did not have a matching entry in this challenge. Explore the community's final results, then find a challenge that works for you.</p>}
          <p role="status" className="cr-note cr-muted">Results are finalized. Entry, team changes and withdrawal are closed.</p>
        </section>
        <section className="cr-card" id="standings" tabIndex={-1} style={{ scrollMarginTop: "1rem" }} aria-labelledby="final-standings-title">
          <div className="cr-heading"><div><span className="cr-kicker">The shared effort</span><h2 id="final-standings-title">Final standings</h2><p className="cr-muted">{score(result.entriesCount)} registered entrants · frozen at finalization</p></div><span className="cr-seal">Locked results</span></div>
          <Tabs value={tab} onValueChange={onTabChange}>
            <TabsList className="cr-tabs" aria-label="Final standings category"><TabsTrigger value="teams">Teams</TabsTrigger><TabsTrigger value="individuals">Individuals</TabsTrigger></TabsList>
            <TabsContent value="individuals">{result.individuals.length ? result.individuals.map(row => <div className="cr-row" key={row.userId}>
              <span className="cr-rank">{rank(row.rank)}</span><div className="cr-name"><strong>{name(row.name, "Participant name unavailable")}</strong>{result.individualPrize.winnerIds.includes(row.userId) && <span className="cr-awarded">Prize winner</span>}</div><span className="cr-score">{score(row.calories)}<small>eligible cal</small></span>
            </div>) : <p className="cr-empty">No individual standings recorded in the final snapshot.</p>}</TabsContent>
            <TabsContent value="teams">{result.teams.length ? result.teams.map(row => <div key={row.teamId} data-testid={`challenge-team-${row.teamId}`}>
              <div className="cr-row fi-row"><span className="cr-rank">{rank(row.rank)}</span><div className="cr-name"><strong>{name(row.name, "Team name unavailable")}</strong><small>{score(row.memberCount)} registered entrants · {score(row.calories)} total cal</small>{result.teamPrize.winnerIds.includes(row.teamId) && <span className="cr-awarded">Prize winner</span>}</div><span className="cr-score fi-score">{score(row.averageCalories)}<small>avg cal / entrant</small></span></div>
              {entry?.teamId === row.teamId && <div className="cr-note"><ContributionPair compact label="Team calories" yourLabel="Your calories" total={row.calories} you={own?.calories} scopeLabel="challenge total" periodLabel={`Final result · ${window}`} loggingPrompt={false} /></div>}
            </div>) : <p className="cr-empty">No team standings recorded in the final snapshot.</p>}</TabsContent>
          </Tabs>
          <p className="cr-note cr-muted">Teams rank by average eligible calories per registered entrant, including zero scorers. Individuals rank by eligible calories; team entrants compete here too.</p>
        </section>
      </>}
      <section className="cr-card cr-rules"><h2>Kept for the record</h2><p className="cr-muted">This challenge's results stay with this date window. Nothing is cleared for a fresh start.</p><details className="cr-note"><summary>Read the challenge rules</summary><ol>{detail.rules.map((rule, index) => <li key={index}>{rule}</li>)}</ol></details></section>
    </div><aside className="cr-side">
      {result && <section className="cr-card" aria-labelledby="allocation-title"><span className="cr-kicker">Recognition, recorded</span><h2 id="allocation-title">Prize allocation</h2>{awards("teamPrize")}{awards("individualPrize")}<p className="cr-muted">Cash payouts are arranged manually after owner review. A recorded allocation does not mean a payment has been made.</p>{result.finalizedAt && <p className="cr-note cr-muted">Finalized {formatChallengeDate(result.finalizedAt)}.</p>}{result.prizeEligibility && <p className="cr-note cr-muted">{result.prizeEligibility.requiredMembers === 0 ? "No minimum participant requirement for prizes." : `Frozen participation review: ${score(result.prizeEligibility.qualifyingMembers)} qualifying members; ${score(result.prizeEligibility.requiredMembers)} required.`}</p>}</section>}
      <section className="cr-card cr-next"><span className="cr-kicker">Take the next step</span><h2>A fresh focus.<br />Your own pace.</h2><p className="cr-muted">Keep what you've built. Browse global challenges when you're ready to move together again.</p><Link href="/global-challenges" className="cr-link">Browse global challenges<ArrowRight size={16} aria-hidden="true" /></Link><p className="cr-muted">No new challenge or entry is created automatically. Your scores, account and history stay intact.</p></section>
      {owner}
    </aside></div>
  </div></div>;
}
