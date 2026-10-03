import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronDown, CircleHelp, Flag, Footprints, Info, ShieldAlert, Trophy, Users, X } from "lucide-react";
import { Link, PreviewControls, PreviewProvider, useGlobalChallenge, useGlobalChallengeAction, useGlobalChallenges, useLocation, useMyTeams, useParams, useToast, type ChallengeInput } from "./_preview";
import { formatChallengeDate, formatRand } from "./_GlobalChallengeForm";
import { IntuitiveForm } from "./_IntuitiveForm";
import "./_intuitive.css";
import "./Intuitive.css";

type ConfirmAction = "publish" | "cancel" | "delete" | "finalize" | "withdraw";
const confirmContent: Record<ConfirmAction, { title: string; description: string; warning?: string; button: string }> = {
  publish: { title: "Ready to publish?", description: "People can enter until the challenge starts. Both prize amounts must be greater than zero.", warning: "Prize eligibility depends on minimum participation, but no minimum has been defined here. Specify and communicate the requirements before promoting this challenge.", button: "Publish challenge" },
  cancel: { title: "Cancel this challenge?", description: "The challenge will close and no one can continue competing. This cannot be undone.", button: "Yes, cancel challenge" },
  delete: { title: "Delete this draft?", description: "This draft will be permanently removed. This cannot be undone.", button: "Delete draft" },
  finalize: { title: "Lock these results?", description: "Review the standings and eligibility first. Finalizing locks the results; any cash payouts are arranged manually.", warning: "Prize eligibility remains conditional on minimum participation. Verify the requirements before finalizing; this preview does not define a threshold.", button: "Finalize results" },
  withdraw: { title: "Leave the challenge?", description: "Your individual entry and any team entry will be withdrawn. You can only re-enter before the start date.", button: "Withdraw my entry" },
};

function ChallengeDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const detail = useGlobalChallenge(id);
  const list = useGlobalChallenges();
  const action = useGlobalChallengeAction();
  const teams = useMyTeams(true);
  const { toast } = useToast();
  const [entryType, setEntryType] = useState<"individual" | "team">("individual");
  const [teamId, setTeamId] = useState("");
  const [tab, setTab] = useState<"teams" | "individuals">("teams");
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!editing && !confirm) return;
    const previous = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !action.isPending) { setEditing(false); setConfirm(null); }
    };
    window.addEventListener("keydown", escape);
    return () => { window.removeEventListener("keydown", escape); previous?.focus(); };
  }, [editing, confirm, action.isPending]);

  const challenge = detail.data?.challenge;
  const canManage = !!list.data?.canManage;
  const canEnter = challenge?.status === "published" && challenge.phase === "upcoming";
  const canEdit = canManage && !!challenge && (challenge.status === "draft" || (canEnter && detail.data?.entriesCount === 0));
  const send = (method: string, path: string, data: unknown | undefined, message: string, after?: () => void) => {
    action.mutate({ method, path: `/${id}${path}`, data }, {
      onSuccess: () => { toast({ title: message }); after?.(); },
      onError: (error: Error) => toast({ title: "Action failed", description: error.message, variant: "destructive" }),
    });
  };
  const openConfirm = (kind: ConfirmAction) => { setAcknowledged(false); setConfirm(kind); };
  const performConfirmed = () => {
    if (!confirm) return;
    const current = confirm;
    const requests: Record<ConfirmAction, [string, string, string]> = {
      publish: ["POST", "/publish", "Challenge published"],
      cancel: ["POST", "/cancel", "Challenge cancelled"],
      delete: ["DELETE", "", "Draft deleted"],
      finalize: ["POST", "/finalize", "Results finalized"],
      withdraw: ["DELETE", "/enter", "Entry withdrawn"],
    };
    const [method, path, message] = requests[current];
    send(method, path, undefined, message, () => { setConfirm(null); if (current === "delete") navigate("/global-challenges"); });
  };
  const save = (data: ChallengeInput) => send("PATCH", "", data, "Challenge updated", () => setEditing(false));

  if (detail.isLoading || list.isLoading) return <main className="faya-intuitive"><div className="fi-container" style={{ padding: "40px 0" }}><div className="fi-card" style={{ height: 280, opacity: .5 }} /><div className="fi-card fi-top-gap" style={{ height: 180, opacity: .5 }} /></div></main>;
  if (detail.isError || list.isError) return <main className="faya-intuitive"><div className="fi-container" style={{ padding: "48px 0" }}><div className="fi-card"><span className="fi-kicker">Something went wrong</span><h1>We couldn't open this challenge.</h1><p className="fi-body">{((detail.error || list.error) as Error)?.message}</p><button type="button" className="fi-button fi-top-gap" onClick={() => { detail.refetch(); list.refetch(); }}>Try again</button></div></div></main>;
  if (!challenge || !detail.data) return <main className="faya-intuitive"><div className="fi-container" style={{ padding: "48px 0" }}><div className="fi-card"><h1>Challenge not found</h1><p className="fi-body">This draft may have been removed.</p><Link className="fi-back fi-top-gap" href="/global-challenges"><ArrowLeft size={16} /> Back to challenges</Link></div></div></main>;

  const { entry, entriesCount, rules } = detail.data;
  const phase = challenge.phase;
  const finished = phase === "finalized";
  const startDay = Date.parse(`${challenge.startDate.slice(0, 10)}T12:00:00Z`);
  const endDay = Date.parse(`${challenge.endDate.slice(0, 10)}T12:00:00Z`);
  const days = Number.isFinite(startDay) && Number.isFinite(endDay) ? Math.max(1, Math.round((endDay - startDay) / 86400000) + 1) : 14;
  const individuals = finished && challenge.results ? challenge.results.individuals : detail.data.individuals;
  const standings = finished && challenge.results ? challenge.results.teams : detail.data.teams;
  const statusText: Record<typeof phase, string> = { draft: "Draft", upcoming: "Entries open", active: "Challenge in progress", ended: "Awaiting results", finalized: "Results final", cancelled: "Cancelled" };
  const nextText = phase === "draft" ? "This challenge is not visible to participants yet." :
    phase === "upcoming" ? entry ? "You're in. Keep moving until the challenge begins." : `A little movement, every day. Enter before ${formatChallengeDate(challenge.startDate)} to take part.` :
    phase === "active" ? "The challenge is on. Every eligible day of movement counts." :
    phase === "ended" ? "The challenge has ended. Standings are provisional while the owner reviews results." :
    phase === "finalized" ? "The results are locked. Any cash payout is arranged manually after review." :
    "This challenge has been cancelled. Entries are closed.";
  const prizeSummary = (kind: "teamPrize" | "individualPrize") => {
    const split = challenge.results?.[kind];
    if (!split) return "Final allocation pending.";
    if (!split.winnerIds.length) return "No eligible winner with a positive score.";
    const names = split.winnerIds.map(winnerId => kind === "teamPrize" ? standings.find(row => row.teamId === winnerId)?.name ?? winnerId : individuals.find(row => row.userId === winnerId)?.name ?? winnerId);
    return `${names.join(", ")} · ${formatRand(split.shareCents)} each${split.remainderCents ? ` · ${formatRand(split.remainderCents)} unallocated remainder` : ""}`;
  };

  return <main className="faya-intuitive">
    <details className="fi-preview-toggle"><summary>Design preview settings <ChevronDown size={14} /></summary><PreviewControls /></details>
    <div className="fi-container">
      <header className="fi-topbar"><Link href="/global-challenges" className="fi-brand" aria-label="FayaFlex challenges"><img className="fi-live-logo" src="/__mockup/images/challenge-intuitive-fayaflex-logo.webp" alt="" />FayaFlex</Link><span className="fi-top-right">Community challenge</span></header>
      <Link href="/global-challenges" className="fi-back"><ArrowLeft size={15} /> All challenges</Link>
      <section className="fi-hero" aria-labelledby="challenge-title">
        <div className="fi-hero-content">
          <span className="fi-eyebrow fi-status"><span className="fi-status-dot" /> {statusText[phase]}</span>
          <h1 id="challenge-title">{days} {days === 1 ? "day" : "days"}.<br /><em>One good habit.</em></h1>
          <p className="fi-hero-sub"><strong>{challenge.title}.</strong> {challenge.description?.replace(/^Move together this October\.\s*/, "").replace(/R2,000 team prize and R1,000 individual prize, conditional on minimum participation\./, "Move with the FayaFlex community, one day at a time.") || "Move with the FayaFlex community, one day at a time."}</p>
          <div className="fi-date-band"><span><CalendarDays size={17} /> {formatChallengeDate(challenge.startDate)} – {formatChallengeDate(challenge.endDate)}</span><span className="fi-timezone">{days} {days === 1 ? "day" : "days"} · End date included · SAST</span></div>
        </div>
      </section>
      <section className="fi-card fi-prize-banner" aria-labelledby="prizes-title"><div><span className="fi-kicker">A little extra motivation</span><h2 id="prizes-title">The prizes</h2></div><div className="fi-prize-grid"><div><small>Team prize</small><strong>{formatRand(challenge.teamPrizeCents)}</strong></div><div><small>Individual prize</small><strong>{formatRand(challenge.individualPrizeCents)}</strong></div></div><div className="fi-condition"><Info size={15} /><span>Prizes are conditional on minimum participation. Requirements have not been specified here; payouts are not guaranteed.</span></div><p className="fi-hint fi-prize-footnote">First-place ties split the relevant prize. Only positive scores can win. Cash payouts are handled manually after review.</p></section>
      <div className="fi-main">
        <div className="fi-primary-col">
          <section className="fi-card fi-action" aria-labelledby="next-action">
            <div className="fi-action-head"><span className="fi-icon-tile">{phase === "finalized" ? <Trophy size={21} /> : phase === "cancelled" ? <X size={21} /> : <Flag size={21} />}</span><div><span className="fi-kicker">Your next step</span><h2 id="next-action">{phase === "draft" ? "Getting ready to launch" : phase === "upcoming" ? entry ? "You're on the start line" : "Find your place in the challenge" : phase === "active" ? "Keep your rhythm going" : phase === "ended" ? "Results are being checked" : phase === "finalized" ? "See how everyone did" : "Challenge closed"}</h2><p className="fi-body">{nextText}</p></div></div>
            <div className="fi-action-content">
              {canEnter && (entry ? <>
                <div className="fi-entry-state" data-testid="entry-confirmation"><CheckCircle2 size={20} /><div><strong>Entry confirmed · {entry.teamId ? teams.data?.find(team => team.id === entry.teamId)?.name ?? "Your team" : "Individual"}</strong><p>{entry.teamId ? "You are also competing in the individual standings." : "Your activity counts toward the individual standings."} Your choice locks when the challenge starts.</p></div></div>
                <button type="button" className="fi-button text" onClick={() => openConfirm("withdraw")} disabled={action.isPending}>Withdraw entry</button>
              </> : <>
                <div className="fi-options" role="group" aria-label="Choose how to enter">
                  <button type="button" data-testid="entry-individual" className="fi-option" aria-pressed={entryType === "individual"} onClick={() => setEntryType("individual")}><span className="fi-option-icon"><Footprints size={20} /></span><span><strong>Just me</strong><small>Compete in individual standings.</small></span></button>
                  <button type="button" data-testid="entry-team" className="fi-option" aria-pressed={entryType === "team"} onClick={() => { setEntryType("team"); if (!teamId && teams.data?.[0]) setTeamId(teams.data[0].id); }}><span className="fi-option-icon"><Users size={20} /></span><span><strong>With my team</strong><small>Count for your team and yourself.</small></span></button>
                </div>
                {entryType === "team" && <><label className="fi-select-label" htmlFor="fi-team-select">Choose one of your teams</label><select id="fi-team-select" className="fi-select" value={teamId} onChange={event => setTeamId(event.target.value)} disabled={teams.isLoading || teams.isError}><option value="">Select a team</option>{teams.data?.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}</select><p className="fi-hint"><Check size={13} style={{ display: "inline", verticalAlign: "middle" }} /> Joining with a team also enters you individually. Your team choice freezes on {formatChallengeDate(challenge.startDate)}.</p></>}
                {teams.isError && entryType === "team" && <p role="alert" className="fi-error">Couldn't load your teams. <button type="button" className="fi-button text" onClick={() => teams.refetch()}>Try again</button></p>}
                {entryType === "team" && !teams.isLoading && !teams.isError && !teams.data?.length && <p className="fi-hint">No teams available. You can still enter as an individual.</p>}
                <button type="button" data-testid="enter-challenge" className="fi-button full" disabled={action.isPending || (entryType === "team" && (teams.isLoading || teams.isError || !teamId))} onClick={() => send("POST", "/enter", { teamId: entryType === "team" ? teamId : null }, "You're entered")}>{action.isPending ? "Entering…" : entryType === "team" ? "Enter with my team" : "Enter as an individual"} <ArrowRight size={16} /></button>
                <p className="fi-hint">Enter before {formatChallengeDate(challenge.startDate)} · Your entry and team choice lock at the start.</p>
              </>)}
              {phase === "upcoming" && challenge.status === "published" && <p className="fi-hint">{entriesCount} {entriesCount === 1 ? "person has" : "people have"} entered so far.</p>}
              {phase === "active" && entry && <div className="fi-entry-state"><CheckCircle2 size={20} /><div><strong>You're taking part{entry.teamId ? ` with ${teams.data?.find(team => team.id === entry.teamId)?.name ?? "your team"}` : " individually"}</strong><p>{entry.teamId ? "Your activity counts in team and individual standings." : "Your activity counts in individual standings."} Entries are locked now.</p></div></div>}
            </div>
          </section>

          <section className="fi-card" aria-labelledby="standings-title">
            <div className="fi-section-heading"><div><span className="fi-kicker">The community</span><h2 id="standings-title">{finished ? "Final results" : "Standings"}</h2><p>{phase === "upcoming" || phase === "draft" ? "The board starts filling up once the challenge begins." : phase === "ended" ? "Provisional until the owner finalizes results." : finished ? "Locked after owner review." : "Scores may change until reviewed."}</p></div><span className="fi-pill">{finished ? "Final" : phase === "ended" ? "In review" : "Live board"}</span></div>
            <div className="fi-tabs" role="tablist" aria-label="Standings category"><button role="tab" type="button" data-testid="tab-teams" id="fi-tab-teams" aria-selected={tab === "teams"} aria-controls="fi-standings-panel" onClick={() => setTab("teams")}>Teams</button><button role="tab" type="button" data-testid="tab-individuals" id="fi-tab-individuals" aria-selected={tab === "individuals"} aria-controls="fi-standings-panel" onClick={() => setTab("individuals")}>Individuals</button></div>
            <div role="tabpanel" id="fi-standings-panel" aria-labelledby={`fi-tab-${tab}`}>
              {tab === "teams" ? standings.length ? standings.map(row => <div className="fi-row" key={row.teamId}><span className="fi-rank">{row.rank}</span><div className="fi-row-name"><strong>{row.name}</strong><small>{row.memberCount} registered {row.memberCount === 1 ? "entrant" : "entrants"} · {row.calories.toLocaleString("en-ZA")} total cal</small></div><span className="fi-score">{row.averageCalories.toLocaleString("en-ZA")}<small>avg cal / entrant</small></span></div>) : <div className="fi-empty"><Users size={24} /><span>No team scores yet. The board will come alive when activity counts.</span></div>
                : individuals.length ? individuals.map(row => <div className="fi-row" key={row.userId}><span className="fi-rank">{row.rank}</span><div className="fi-row-name"><strong>{row.name}</strong></div><span className="fi-score">{row.calories.toLocaleString("en-ZA")}<small>eligible cal</small></span></div>) : <div className="fi-empty"><Footprints size={24} /><span>No individual scores yet. There's room for everyone's first step.</span></div>}
            </div>
            <p className="fi-hint">{tab === "teams" ? "Teams rank by average calories per registered entrant, including anyone with zero." : "Individuals rank by eligible calories. Team entrants appear here too."}</p>
          </section>

          <section className="fi-card" aria-labelledby="rules-title"><span className="fi-kicker">The essentials</span><h2 id="rules-title">How it works</h2><ul className="fi-rule-summary"><li><CheckCircle2 /> Enter solo or with a team. Team entrants also compete as individuals.</li><li><CheckCircle2 /> Move from {formatChallengeDate(challenge.startDate)} through {formatChallengeDate(challenge.endDate)} in SAST. The final day counts.</li><li><CheckCircle2 /> Teams are scored by average per registered entrant, even if someone records zero. Individuals are scored on eligible calories.</li></ul><details className="fi-disclosure" data-testid="full-rules"><summary>Read the full rules <ChevronDown size={16} /></summary><ol>{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ol></details></section>
        </div>
        <aside className="fi-side-col">
          {canManage && <section className="fi-card fi-owner" aria-labelledby="owner-title" data-testid="owner-controls"><span className="fi-kicker">Only you can see this</span><h2 id="owner-title">Challenge controls</h2><p className="fi-body">{phase === "draft" ? "Finish the details, then publish when you're ready." : phase === "ended" ? "Check provisional standings and eligibility before locking results." : "Manage this challenge and its current state."}</p><div className="fi-owner-note"><ShieldAlert size={15} style={{ display:"inline", verticalAlign:"middle", marginRight:5 }} /> Specify and communicate minimum participation requirements before promoting this challenge. No minimum is defined in the challenge data.</div><div className="fi-owner-actions">
            {canEdit && <button type="button" className="fi-button secondary" data-testid="edit-challenge" disabled={action.isPending} onClick={() => setEditing(true)}>Edit details</button>}
            {challenge.status === "draft" && <><button type="button" className="fi-button" data-testid="publish-challenge" disabled={action.isPending || challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0} onClick={() => openConfirm("publish")}>Publish challenge</button><button type="button" className="fi-button danger" onClick={() => openConfirm("delete")} disabled={action.isPending}>Delete draft</button></>}
            {challenge.status === "published" && phase === "ended" && <button type="button" className="fi-button" data-testid="finalize-results" disabled={action.isPending} onClick={() => openConfirm("finalize")}>Finalize results</button>}
            {challenge.status === "published" && <button type="button" className="fi-button danger" data-testid="cancel-challenge" disabled={action.isPending} onClick={() => openConfirm("cancel")}>Cancel challenge</button>}
          </div>{challenge.status === "draft" && (challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0) && <p className="fi-muted">Both prizes must be positive to publish.</p>}{canEnter && entriesCount > 0 && <p className="fi-muted">Editing is locked because people have entered.</p>}</section>}
          {finished && challenge.results && <section className="fi-card" aria-labelledby="allocation-title"><span className="fi-kicker">After review</span><h2 id="allocation-title">Prize allocation</h2><div className="fi-result"><strong>Team prize</strong><p>{prizeSummary("teamPrize")}</p></div><div className="fi-result"><strong>Individual prize</strong><p>{prizeSummary("individualPrize")}</p></div><p className="fi-hint">Conditional on minimum participation. Ties split prizes equally; whole-cent remainders stay unallocated. Manual payout only.</p>{challenge.finalizedAt && <p className="fi-hint">Finalized {formatChallengeDate(challenge.finalizedAt)}.</p>}</section>}
          <section className="fi-card"><CircleHelp size={20} color="#197a48" /><h3 style={{ marginTop:9 }}>Consistency over intensity.</h3><p className="fi-body">Show up in a way that works for you. The good days add up.</p></section>
        </aside>
      </div>
    </div>
    {editing && <div className="fi-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !action.isPending) setEditing(false); }}><div className="fi-dialog" role="dialog" aria-modal="true" aria-labelledby="fi-edit-title" ref={dialogRef} tabIndex={-1}><h2 id="fi-edit-title">Edit challenge</h2><IntuitiveForm key={challenge.id} initial={challenge} pending={action.isPending} onSubmit={save} onCancel={() => setEditing(false)} /></div></div>}
    {confirm && <div className="fi-dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !action.isPending) setConfirm(null); }}><div className="fi-dialog" role="alertdialog" aria-modal="true" aria-labelledby="fi-confirm-title" aria-describedby="fi-confirm-description" ref={dialogRef} tabIndex={-1}><span className="fi-kicker">Please confirm</span><h2 id="fi-confirm-title">{confirmContent[confirm].title}</h2><p id="fi-confirm-description">{confirmContent[confirm].description}</p>{confirmContent[confirm].warning && <p className="fi-warning"><ShieldAlert size={16} style={{ display:"inline", verticalAlign:"middle", marginRight:6 }} />{confirmContent[confirm].warning}</p>}{(confirm === "publish" || confirm === "finalize") && <label style={{ display:"flex", alignItems:"flex-start", gap:9, marginTop:16, fontSize:12, lineHeight:1.5, cursor:"pointer" }}><input type="checkbox" checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} style={{ width:18, height:18, accentColor:"#197a48", flex:"none" }} /> I understand the participation condition needs to be communicated and checked separately.</label>}<div className="fi-dialog-actions"><button type="button" className="fi-button secondary" onClick={() => setConfirm(null)} disabled={action.isPending}>Keep as is</button><button type="button" data-testid="confirm-action" className={`fi-button ${confirm === "cancel" || confirm === "delete" || confirm === "withdraw" ? "danger" : ""}`} disabled={action.isPending || ((confirm === "publish" || confirm === "finalize") && !acknowledged)} onClick={performConfirmed}>{action.isPending ? "Working…" : confirmContent[confirm].button}</button></div></div></div>}
  </main>;
}

export function Intuitive() {
  return <PreviewProvider initialOwner={false}><ChallengeDetail /></PreviewProvider>;
}

export default Intuitive;