import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ArrowLeft, CalendarDays, CheckCircle2, ChevronDown, CircleHelp, Footprints, Info, Users } from "lucide-react";
import type { ChallengeDetails } from "@/hooks/use-global-challenges";
import { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import ContributionPair from "@/components/ContributionPair";
import { challengeTeamContribution } from "@shared/contribution";
import { useAuth } from "@/hooks/use-auth";
import "./challenge-experience.css";
import "./challenge-experience-hero.css";

const standingScore = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0
  ? value.toLocaleString() : "Unavailable";

export default function ChallengeExperience({ detail, children, owner, eligibility, allocation, viewToggle, onBoardCategory }: {
  detail: ChallengeDetails;
  children: ReactNode;
  owner: ReactNode;
  eligibility: ReactNode;
  allocation: ReactNode;
  viewToggle?: ReactNode;
  onBoardCategory?: () => void;
}) {
  const [tab, setTab] = useState("individuals");
  const { user } = useAuth();
  const { challenge, rules, prizeEligibility } = detail;
  const finished = challenge.phase === "finalized";
  const standingsSource = finished && challenge.results ? challenge.results.teams : detail.teams;
  const individualSource = finished && challenge.results ? challenge.results.individuals : detail.individuals;
  const standings = Array.isArray(standingsSource) ? standingsSource : [];
  const individuals = Array.isArray(individualSource) ? individualSource : [];
  const contributionSource = finished ? challenge.results : detail;
  const hasContributionSnapshot = Array.isArray(contributionSource?.teams) && Array.isArray(contributionSource?.individuals);
  const contributionWindow = `${finished ? challenge.results ? "Final result · " : "Final result unavailable · " : ""}${formatChallengeDate(challenge.startDate)} through ${formatChallengeDate(challenge.endDate)} · SAST`;
  const days = Math.max(1, Math.round((Date.parse(challenge.endDate.slice(0, 10)) - Date.parse(challenge.startDate.slice(0, 10))) / 86400000) + 1);
  const statusText = { draft: "Draft", upcoming: "Upcoming challenge", active: "Challenge in progress", ended: "Awaiting results", finalized: "Results final", cancelled: "Cancelled" };
  return <div className="faya-intuitive">
    <div className="fi-container">
      <header className="fi-topbar">
        <Link href="/global-challenges" className="fi-brand" aria-label="FayaFlex challenges"><img className="fi-live-logo" src="/fayaflex-logo.webp" alt="" />FayaFlex</Link>
        <span className="fi-top-right">Community challenge</span>
      </header>
      {viewToggle}
      <Link href="/global-challenges" className="fi-back"><ArrowLeft size={15} /> All global challenges</Link>
      <section className="fi-hero" aria-labelledby="challenge-title">
        <div className="fi-hero-content">
          <span className="fi-eyebrow fi-status"><span className="fi-status-dot" />{statusText[challenge.phase]}</span>
          <h1 id="challenge-title">{days} {days === 1 ? "day" : "days"}.<br /><em>One good habit.</em></h1>
          <p className="fi-hero-sub"><strong>{challenge.title}</strong>{challenge.description && <>. {challenge.description}</>}</p>
          <div className="fi-date-band"><span><CalendarDays size={17} />{formatChallengeDate(challenge.startDate)} – {formatChallengeDate(challenge.endDate)}</span><span className="fi-timezone">End date included · SAST</span></div>
        </div>
      </section>
      <section className="fi-card fi-prize-banner" aria-labelledby="prizes-title">
        <div><span className="fi-kicker">A little extra motivation</span><h2 id="prizes-title">The prizes</h2></div>
        <div className="fi-prize-grid"><div><small>Team prize</small><strong>{formatRand(challenge.teamPrizeCents)}</strong></div><div><small>Individual prize</small><strong>{formatRand(challenge.individualPrizeCents)}</strong></div></div>
        <div className="fi-condition"><Info size={15} /><span>{prizeEligibility
          ? prizeEligibility.requiredMembers === 0 ? "No minimum participant requirement. Prize amounts and scoring rules are unchanged." : `Prizes require ${prizeEligibility.requiredMembers} qualifying active members. ${prizeEligibility.eligible ? "The participation requirement is met." : "The participation requirement is not yet met."}`
          : "Only positive eligible scores can win. Check the challenge rules before entering."}</span></div>
        <p className="fi-hint fi-prize-footnote">First-place ties split the relevant prize. Cash payouts are handled manually after review.</p>
      </section>
      <div className="fi-main">
        <div className="fi-primary-col">
          {children}
          <section className="fi-card" id="standings" tabIndex={-1} style={{ scrollMarginTop: "1rem" }} aria-labelledby="standings-title">
            <div className="fi-section-heading"><div><span className="fi-kicker">The community</span><h2 id="standings-title">{finished ? "Final results" : "Standings"}</h2><p>{challenge.phase === "ended" ? "Provisional until the owner finalizes results." : finished ? "Locked after owner review." : "Scores may change until reviewed."}</p></div><span className="fi-pill">{finished ? "Final" : challenge.phase === "ended" ? "In review" : challenge.phase === "active" ? "Live board" : statusText[challenge.phase]}</span></div>
            <Tabs value={tab} onValueChange={value => { setTab(value); onBoardCategory?.(); }}>
              <TabsList className="fi-tabs w-full" aria-label="Standings category"><TabsTrigger value="teams">Teams</TabsTrigger><TabsTrigger value="individuals">Individuals</TabsTrigger></TabsList>
              <TabsContent value="teams">{standings.length ? standings.map(row => {
                const ownTeam = !!user?.id && detail.entry?.userId === user.id &&
                  detail.entry.teamId === row.teamId;
                const contribution = ownTeam && hasContributionSnapshot ? challengeTeamContribution(detail, user!.id, row.teamId) : null;
                return <div key={row.teamId} data-testid={`challenge-team-${row.teamId}`}>
                  <div className="fi-row"><span className="fi-rank">{row.rank}</span><div className="fi-row-name"><strong>{row.name}</strong><small>{row.memberCount} registered {row.memberCount === 1 ? "entrant" : "entrants"} · {standingScore(row.calories)} total cal</small></div><span className="fi-score">{standingScore(row.averageCalories)}<small>avg cal / entrant</small></span></div>
                  {ownTeam && <div className="py-3"><ContributionPair compact
                    label="Team calories" yourLabel="Your calories"
                    total={contribution?.total ?? row.calories} you={contribution?.you}
                    scopeLabel="challenge total" periodLabel={contributionWindow}
                    loggingPrompt={challenge.phase === "active"} /></div>}
                </div>;
              }) : <div className="fi-empty"><Users size={24} /><span>No team scores yet.</span></div>}</TabsContent>
              <TabsContent value="individuals">{individuals.length ? individuals.map(row => <div className="fi-row" key={row.userId}><span className="fi-rank">{row.rank}</span><div className="fi-row-name"><strong>{row.name}</strong></div><span className="fi-score">{standingScore(row.calories)}<small>eligible cal</small></span></div>) : <div className="fi-empty"><Footprints size={24} /><span>No individual scores yet.</span></div>}</TabsContent>
            </Tabs>
            <p className="fi-hint">{tab === "teams" ? "Teams rank by average calories per registered entrant, including anyone with zero." : "Individuals rank by eligible calories. Team entrants appear here too."}</p>
          </section>
          <section className="fi-card" aria-labelledby="rules-title">
            <span className="fi-kicker">The essentials</span><h2 id="rules-title">How it works</h2>
            <ul className="fi-rule-summary"><li><CheckCircle2 />Enter solo or with a team. Team entrants also compete as individuals.</li><li><CheckCircle2 />Move from {formatChallengeDate(challenge.startDate)} through {formatChallengeDate(challenge.endDate)} in SAST. The final day counts.</li><li><CheckCircle2 />Teams are scored by average per registered entrant, including zero scorers. Individuals are scored on eligible calories.</li></ul>
            <details className="fi-disclosure"><summary>Read the full rules <ChevronDown size={16} /></summary><ol>{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ol><p className="fi-hint">Daily calories are capped to avoid duplicate activity counting. Only positive scores can win. Tied winners split the relevant prize equally. Results are subject to owner review; payouts are manual.</p></details>
            {challenge.phase === "ended" && <p className="fi-hint">Challenge ended. Standings are awaiting owner review and finalization.</p>}
            {finished && <p className="fi-hint">Results finalized{challenge.finalizedAt ? ` on ${formatChallengeDate(challenge.finalizedAt)}` : ""}. Payouts are manual.</p>}
          </section>
        </div>
        <aside className="fi-side-col">{owner}{eligibility}{allocation}<section className="fi-card"><CircleHelp size={20} /><h3 className="mt-2">Consistency over intensity.</h3><p className="fi-body">Show up in a way that works for you. The good days add up.</p></section></aside>
      </div>
    </div>
  </div>;
}