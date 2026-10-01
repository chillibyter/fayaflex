import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { challengeEntryCutoff } from "@shared/globalChallenge";
import { Link, useParams, useLocation } from "wouter";
import { ArrowLeft, CalendarDays, Crown, Flame, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useGlobalChallenges, useGlobalChallenge, useGlobalChallengeAction, useMyTeams, type ChallengeInput, type ChallengeDetails } from "@/hooks/use-global-challenges";
import GlobalChallengeForm, { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";
import ChallengePrizeEligibility from "@/components/ChallengePrizeEligibility";
import { trackEvent } from "@/lib/analytics";

type ConfirmAction = "publish" | "cancel" | "delete" | "finalize" | "withdraw";
type EntryOperation = "enter" | "update" | "withdraw";
type EntryFeedback = { operation: EntryOperation; kind: "success" | "error"; message: string };
const entryEvents: Record<EntryOperation, string> = {
  enter: "global_challenge_entry",
  update: "global_challenge_entry_update",
  withdraw: "global_challenge_entry_withdrawal",
};

function entryFailure(error: unknown): { category: string; message: string } {
  const status = error instanceof Error ? /^(\d{3}):/.exec(error.message)?.[1] : undefined;
  switch (status) {
    case "400": return { category: "eligibility", message: "Your team choice could not be accepted. Refresh your teams and choose an active team you currently belong to, or enter individually." };
    case "401": return { category: "authentication", message: "Your session has expired. Sign in again, then return to this challenge." };
    case "403": return { category: "permission", message: "You do not have permission to change this entry. Refresh the challenge to check its current state." };
    case "404": return { category: "unavailable", message: "This challenge is no longer available. Return to all global challenges." };
    case "409": return { category: "registration_closed", message: "Entry changes are no longer available. Refresh the challenge to check the registration cutoff and current status." };
    default: return { category: "request_failed", message: "We couldn't confirm your change. Refresh your entry to check whether it was saved, then try again if needed." };
  }
}
const confirmations: Record<ConfirmAction, { title: string; description: string; button: string }> = {
  publish: { title: "Publish this challenge?", description: "Participants can enter until the registration cutoff shown on this page. Both prizes must be positive.", button: "Publish" },
  cancel: { title: "Cancel this challenge?", description: "The challenge will close and participants will no longer be able to compete. This cannot be undone.", button: "Cancel challenge" },
  delete: { title: "Delete this draft?", description: "This draft will be permanently removed.", button: "Delete draft" },
  finalize: { title: "Lock the results?", description: "Review the standings first. Finalizing locks results for the completed challenge. Cash payouts are handled manually.", button: "Finalize results" },
  withdraw: { title: "Withdraw your entry?", description: "You will leave this challenge and your selected team entry. You can re-enter only before the registration cutoff.", button: "Withdraw" },
};

export default function GlobalChallengeDetail() {
  const { id = "" } = useParams<{ id: string }>();
  const [, navigate] = useLocation();
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmAction | null>(null);
  const [teamId, setTeamId] = useState("individual");
  const [now, setNow] = useState(() => Date.now());
  const [pendingEntry, setPendingEntry] = useState<EntryOperation | null>(null);
  const [entryFeedback, setEntryFeedback] = useState<EntryFeedback | null>(null);
  const entryLock = useRef(false);
  const viewedChallenge = useRef<string | null>(null);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const detail = useGlobalChallenge(id);
  const list = useGlobalChallenges();
  const action = useGlobalChallengeAction();
  const challenge = detail.data?.challenge;
  useEffect(() => {
    setTeamId(detail.data?.entry?.teamId ?? "individual");
  }, [id, detail.data?.entry?.teamId]);
  useEffect(() => {
    setEntryFeedback(null);
    setNow(Date.now());
  }, [id]);
  useEffect(() => {
    if (!challenge || challenge.status !== "published") return;
    const remaining = challengeEntryCutoff(challenge).getTime() - Date.now();
    if (remaining <= 0) {
      if (now < challengeEntryCutoff(challenge).getTime()) setNow(Date.now());
      return;
    }
    // Long-future challenges must not overflow the browser's timeout limit.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [id, challenge?.startDate, challenge?.endDate, challenge?.registrationCutoffDate, challenge?.status, now]);
  const canManage = !!list.data?.canManage;
  const canEdit = canManage && !!challenge && (challenge.status === "draft" || (challenge.phase === "upcoming" && challenge.status === "published" && detail.data?.entriesCount === 0));
  const canEnter = !!challenge && challenge.status === "published" && now < challengeEntryCutoff(challenge).getTime();
  const teams = useMyTeams(!!canEnter);
  const busy = action.isPending || pendingEntry !== null;
  useEffect(() => {
    if (!challenge || !detail.data || !list.data || detail.isError || list.isError || viewedChallenge.current === id) return;
    viewedChallenge.current = id;
    trackEvent("global_challenge_viewed", {
      location: "challenge_detail",
      role: canManage ? "owner" : "participant",
      entry_status: detail.data.entry ? "entered" : "not_entered",
      registration: canEnter ? "open" : "closed",
    });
  }, [id, challenge, detail.data, list.data, detail.isError, list.isError, canManage, canEnter]);

  const changeEntry = async (operation: EntryOperation) => {
    if (entryLock.current || action.isPending || !challenge) return;
    // Recheck the real clock on submission, including confirmation-dialog retries.
    if (challenge.status !== "published" || Date.now() >= challengeEntryCutoff(challenge).getTime()) {
      setNow(Date.now());
      setEntryFeedback({ operation, kind: "error", message: "Registration is closed. Entry, team changes and withdrawal are no longer available." });
      return;
    }
    const existingEntry = detail.data?.entry;
    if ((operation === "enter" && existingEntry) || (operation !== "enter" && !existingEntry)) return;
    if (operation !== "withdraw" && (teams.isLoading || teams.isError)) return;
    if (operation === "update" && (existingEntry?.teamId ?? "individual") === teamId) return;

    entryLock.current = true;
    setPendingEntry(operation);
    setEntryFeedback(null);
    const dimensions = {
      location: "challenge_detail",
      entry_type: (operation === "withdraw" ? existingEntry?.teamId : teamId !== "individual") ? "team" : "individual",
      role: canManage ? "owner" : "participant",
    };
    trackEvent(`${entryEvents[operation]}_started`, dimensions);
    try {
      const result: ChallengeDetails = await action.mutateAsync({
        method: operation === "withdraw" ? "DELETE" : "POST",
        path: `/${id}/enter`,
        data: operation === "withdraw" ? undefined : { teamId: teamId === "individual" ? null : teamId },
      });
      // Entry mutations return authoritative detail. Cancel older reads so a
      // stale pre-entry snapshot cannot expose a second "Enter" button.
      if (!result?.challenge || !Object.prototype.hasOwnProperty.call(result, "entry") ||
        (operation === "withdraw" ? result.entry !== null : !result.entry)) {
        throw new Error("Entry confirmation unavailable");
      }
      await queryClient.cancelQueries({ queryKey: [`/api/global-challenges/${id}`] });
      queryClient.setQueryData([`/api/global-challenges/${id}`], result);
      const message = operation === "enter"
        ? "You're entered. Next, log an activity or connect a health device to build your score."
        : operation === "update" ? "Team choice updated. Your individual entry is still active."
        : "Entry withdrawn. You can enter again before the registration cutoff.";
      setEntryFeedback({ operation, kind: "success", message });
      if (operation === "withdraw") { setConfirm(null); setTeamId("individual"); }
      trackEvent(`${entryEvents[operation]}_succeeded`, dimensions);
      toast({ title: operation === "enter" ? "You're entered" : operation === "update" ? "Team choice updated" : "Entry withdrawn" });
    } catch (error) {
      const failure = entryFailure(error);
      setEntryFeedback({ operation, kind: "error", message: failure.message });
      trackEvent(`${entryEvents[operation]}_failed`, { ...dimensions, reason: failure.category });
    } finally {
      entryLock.current = false;
      setPendingEntry(null);
    }
  };

  const send = (method: string, path: string, data: unknown | undefined, message: string, after?: () => void) => {
    if (entryLock.current || action.isPending) return;
    action.mutate({ method, path: `/${id}${path}`, data }, {
      onSuccess: () => { toast({ title: message }); after?.(); },
      onError: (error: Error) => toast({ title: "Action failed", description: error.message, variant: "destructive" }),
    });
  };
  const onConfirm = () => {
    if (!confirm) return;
    if (confirm === "withdraw") { void changeEntry("withdraw"); return; }
    const current = confirm;
    const requests: Record<Exclude<ConfirmAction, "withdraw">, [string, string, string]> = {
      publish: ["POST", "/publish", "Challenge published"],
      cancel: ["POST", "/cancel", "Challenge cancelled"],
      delete: ["DELETE", "", "Draft deleted"],
      finalize: ["POST", "/finalize", "Results finalized"],
    };
    const [method, path, message] = requests[current];
    send(method, path, undefined, message, () => { setConfirm(null); if (current === "delete") navigate("/global-challenges"); });
  };
  const save = (data: ChallengeInput) => send("PATCH", "", data, "Challenge updated", () => setEditing(false));

  if (detail.isLoading || list.isLoading) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-6" aria-busy="true"><p role="status" className="text-sm text-muted-foreground">Loading challenge and entry status…</p><Skeleton className="h-10 w-2/3" /><Skeleton className="h-52 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (detail.isError || list.isError || !detail.data) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-8"><Link href="/global-challenges" className="text-sm text-primary">Back to global challenges</Link><Card><CardContent className="space-y-3 py-8 text-center"><p role="alert">Could not load this challenge or confirm your entry status.</p><p className="text-sm text-muted-foreground">Entry actions are unavailable until the challenge loads. Your existing entry has not been changed.</p><Button variant="outline" disabled={detail.isFetching || list.isFetching} onClick={() => { detail.refetch(); list.refetch(); }}>{detail.isFetching || list.isFetching ? "Retrying…" : "Try again"}</Button></CardContent></Card></div>;
  if (!challenge) return null;
  const { entry, entriesCount, rules } = detail.data;
  const registrationText = challenge.registrationCutoffDate
    ? `through 6 October 2026 (closes 00:00 on ${formatChallengeDate(challenge.registrationCutoffDate)} SAST)`
    : `before ${formatChallengeDate(challenge.startDate)} SAST`;
  const finished = challenge.phase === "finalized";
  const blockedText = challenge.status === "draft" ? "This challenge is a draft. Entry opens only after the owner publishes it."
    : challenge.status === "cancelled" ? "This challenge was cancelled. Entry, team changes and withdrawal are unavailable."
    : challenge.status === "finalized" ? "Results are finalized. Entry, team changes and withdrawal are closed."
    : "Registration is closed. Entry, team changes and withdrawal are no longer available.";
  const individuals = finished && challenge.results ? challenge.results.individuals : detail.data.individuals;
  const standings = finished && challenge.results ? challenge.results.teams : detail.data.teams;
  const prizeSummary = (kind: "teamPrize" | "individualPrize") => {
    const split = challenge.results?.[kind];
    if (!split) return "Final prize allocation pending.";
    if (!split.winnerIds.length) return "No eligible winner with a positive score.";
    const names = split.winnerIds.map(id => kind === "teamPrize" ? standings.find(row => row.teamId === id)?.name ?? id : individuals.find(row => row.userId === id)?.name ?? id);
    return `${names.join(", ")} · ${formatRand(split.shareCents)} each${split.remainderCents ? ` · ${formatRand(split.remainderCents)} rounding remainder` : ""}`;
  };
  return (
    <div className="mx-auto max-w-screen-lg space-y-5 px-4 py-6 pb-24">
      <Link href="/global-challenges" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> All global challenges</Link>
      <div className="space-y-2"><div className="flex flex-wrap items-center gap-2"><Badge variant="secondary" className="capitalize">{challenge.phase}</Badge><span className="text-xs text-muted-foreground">Africa/Johannesburg (SAST)</span></div><h1 className="text-3xl font-bold tracking-tight">{challenge.title}</h1><p className="text-muted-foreground">{challenge.description || "A shared activity challenge for the FayaFlex community."}</p></div>
       <Card><CardContent className="grid gap-4 p-5 sm:grid-cols-3"><div><p className="text-xs uppercase tracking-wide text-muted-foreground">Challenge window</p><p className="mt-1 flex items-center gap-2 font-semibold"><CalendarDays className="h-4 w-4 text-primary" /> {formatChallengeDate(challenge.startDate)} – {formatChallengeDate(challenge.endDate)}</p><p className="mt-1 text-xs text-muted-foreground">End date included, SAST</p><p className="mt-1 text-xs text-muted-foreground">Entry and team choice {registrationText}.</p></div><div><p className="text-xs uppercase tracking-wide text-muted-foreground">Team prize</p><p className="mt-1 text-xl font-bold">{formatRand(challenge.teamPrizeCents)}</p></div><div><p className="text-xs uppercase tracking-wide text-muted-foreground">Individual prize</p><p className="mt-1 text-xl font-bold">{formatRand(challenge.individualPrizeCents)}</p></div></CardContent></Card>
      <ChallengePrizeEligibility detail={detail.data} canManage={canManage} pending={busy} review={(activityId, effectiveAt, approved) => send("POST", "/activity-review", { activityId, effectiveAt, approved }, approved ? "Activity approved" : "Approval revoked")} />
      {canManage && <Card><CardHeader><CardTitle className="text-base">Owner controls</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-2 pt-0">
        {canEdit && <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>}
        {challenge.status === "draft" && <><Button disabled={busy || challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0} onClick={() => setConfirm("publish")}>Publish</Button><Button variant="destructive" disabled={busy} onClick={() => setConfirm("delete")}>Delete draft</Button></>}
        {challenge.status === "published" && challenge.phase !== "ended" && <Button variant="destructive" disabled={busy} onClick={() => setConfirm("cancel")}>Cancel challenge</Button>}
        {challenge.status === "published" && challenge.phase === "ended" && <><Button disabled={busy || detail.data.prizeEligibility?.eligible === false} onClick={() => setConfirm("finalize")}>Finalize results</Button><Button variant="destructive" disabled={busy} onClick={() => setConfirm("cancel")}>Cancel challenge</Button></>}
        {challenge.status === "draft" && (challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0) && <p className="w-full text-xs text-muted-foreground">Set positive team and individual prizes to publish.</p>}
        {challenge.status === "published" && challenge.phase === "upcoming" && entriesCount > 0 && <p className="w-full text-xs text-muted-foreground">Editing is locked because participants have entered.</p>}
      </CardContent></Card>}
      <Card data-testid="challenge-entry-journey" aria-busy={pendingEntry !== null}><CardHeader><CardTitle className="text-base">{entry ? "Your entry" : canEnter ? "Enter the challenge" : "Entry unavailable"}</CardTitle></CardHeader><CardContent className="space-y-3 pt-0">
        {entry && <p className="text-sm">You're entered{entry.teamId ? ` with ${teams.data?.find(t => t.id === entry.teamId)?.name ?? "your team"}` : " as an individual"}. {canEnter ? `You can change your team or withdraw ${registrationText}.` : "Your registered choice is locked."}</p>}
        {entryFeedback && <p role={entryFeedback.kind === "error" ? "alert" : "status"} className={`text-sm ${entryFeedback.kind === "error" ? "text-destructive" : "font-medium"}`}>{entryFeedback.message}</p>}
        {pendingEntry && <p role="status" className="text-sm text-muted-foreground">{pendingEntry === "enter" ? "Submitting your entry…" : pendingEntry === "update" ? "Saving your team choice…" : "Withdrawing your entry…"} Please wait for confirmation.</p>}
        {!canEnter ? <><p role="status" className="text-sm text-muted-foreground">{blockedText}</p><p className="text-sm text-muted-foreground">{challenge.status === "draft" ? "Check back after publication for entry details." : "You can still review the standings and challenge rules below."}</p></>
          : <>
            {!entry && <p className="text-sm text-muted-foreground">Enter {registrationText}. Join individually or represent an active team you belong to. A team choice also keeps you in the individual competition.</p>}
            {teams.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading your eligible teams before you can choose an entry…</p>}
            {teams.isError && <div role="alert" className="space-y-2 text-sm text-destructive"><p>Could not load your teams. Entry and team changes are unavailable until your teams load.</p><Button variant="outline" size="sm" disabled={teams.isFetching} onClick={() => teams.refetch()}>{teams.isFetching ? "Retrying teams…" : "Retry loading teams"}</Button></div>}
            {!teams.isLoading && !teams.isError && !teams.data?.length && <p className="text-sm text-muted-foreground">You don't belong to an eligible team yet. You can enter individually now, or <Link href="/teams" className="text-primary underline">join a team</Link> before choosing it here.</p>}
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select value={teamId} onValueChange={value => { setTeamId(value); setEntryFeedback(null); }} disabled={teams.isLoading || teams.isError || busy}>
                <SelectTrigger aria-label="Entry type or team" className="w-full sm:w-64"><SelectValue placeholder="Choose entry" /></SelectTrigger>
                <SelectContent><SelectItem value="individual">Individual only</SelectItem>{teams.data?.map(team => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}</SelectContent>
              </Select>
              {entry
                ? <><Button variant="outline" disabled={busy || teams.isLoading || teams.isError || (entry.teamId ?? "individual") === teamId} onClick={() => void changeEntry("update")}>{pendingEntry === "update" ? "Updating…" : entryFeedback?.kind === "error" && entryFeedback.operation === "update" ? "Try update again" : "Update team"}</Button><Button variant="outline" disabled={busy} onClick={() => { setEntryFeedback(null); setConfirm("withdraw"); }}>Withdraw entry</Button></>
                : <Button disabled={busy || teams.isLoading || teams.isError} onClick={() => void changeEntry("enter")}>{pendingEntry === "enter" ? "Entering…" : entryFeedback?.kind === "error" && entryFeedback.operation === "enter" ? "Try entry again" : "Enter challenge"}</Button>}
            </div>
          </>}
        {entryFeedback?.kind === "error" && <Button variant="outline" size="sm" disabled={busy || detail.isFetching} onClick={() => { detail.refetch(); teams.refetch(); }}>{detail.isFetching ? "Refreshing entry…" : "Refresh entry status"}</Button>}
        {entry && challenge.status === "published" && <div className="space-y-2 border-t pt-3">{challenge.phase === "ended"
          ? <p className="text-sm font-medium">Next: review the standings below while the owner reviews and finalizes results. New activity will not count for this ended challenge.</p>
          : <><p className="text-sm font-medium">Next: build your score during the challenge window.</p><div className="flex flex-wrap gap-3 text-sm"><Link href="/track?tab=manual" className="text-primary underline">Log an activity</Link><Link href="/track?tab=devices" className="text-primary underline">Connect a health device</Link></div><p className="text-xs text-muted-foreground">Only eligible activity within the challenge dates counts. Review the rules below.</p></>}</div>}
      </CardContent></Card>
       {challenge.status === "published" && <p className="text-sm text-muted-foreground">{entriesCount} {entriesCount === 1 ? "person has" : "people have"} entered. {canEnter ? `Entry, withdrawal and team choice remain open ${registrationText}.` : "Entry, withdrawal and team choice are closed; the registered team denominator is frozen."}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Users className="h-5 w-5 text-primary" /> Team {finished ? "results" : "standings"}</CardTitle></CardHeader><CardContent className="space-y-2 pt-0">{standings.length ? standings.map(row => <div key={row.teamId} className="flex items-center gap-3 border-b py-3 last:border-0"><span className="w-7 text-sm font-bold text-primary">#{row.rank}</span><div className="min-w-0 flex-1"><p className="truncate font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.memberCount} registered {row.memberCount === 1 ? "member" : "members"} · {row.calories.toLocaleString()} total cal</p></div><span className="text-right font-semibold">{row.averageCalories.toLocaleString()}<span className="block text-xs font-normal text-muted-foreground">avg cal</span></span></div>) : <p className="py-5 text-sm text-muted-foreground">No team scores yet.</p>}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Flame className="h-5 w-5 text-primary" /> Individual {finished ? "results" : "standings"}</CardTitle></CardHeader><CardContent className="space-y-2 pt-0">{individuals.length ? individuals.map(row => <div key={row.userId} className="flex items-center gap-3 border-b py-3 last:border-0"><span className="w-7 text-sm font-bold text-primary">#{row.rank}</span><p className="min-w-0 flex-1 truncate font-semibold">{row.name}</p><span className="font-semibold">{row.calories.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">cal</span></span></div>) : <p className="py-5 text-sm text-muted-foreground">No individual scores yet.</p>}</CardContent></Card>
      </div>
      {finished && challenge.results && <Card><CardHeader><CardTitle className="text-lg">Prize allocation</CardTitle></CardHeader><CardContent className="grid gap-4 pt-0 text-sm sm:grid-cols-2"><div><p className="font-semibold">Team prize</p><p className="mt-1 text-muted-foreground">{prizeSummary("teamPrize")}</p></div><div><p className="font-semibold">Individual prize</p><p className="mt-1 text-muted-foreground">{prizeSummary("individualPrize")}</p></div><p className="sm:col-span-2 text-xs text-muted-foreground">Ties split the prize equally. Cash payout is arranged manually after owner review.</p></CardContent></Card>}
      <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Crown className="h-5 w-5 text-primary" /> How it works</CardTitle></CardHeader><CardContent className="space-y-3 pt-0 text-sm text-muted-foreground"><ul className="list-disc space-y-2 pl-5">{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul><p>Team rank is based on average calories per registered member, including members with zero calories. Individual rank uses total calories. Daily calories are capped to avoid duplicate activity counting.</p><p>Only positive scores can win. Tied winners split the relevant prize equally. Results are subject to owner review; cash payouts are handled manually.</p>{challenge.phase === "ended" && <p className="font-medium text-foreground">Challenge ended. Standings are awaiting owner review and finalization.</p>}{finished && <p className="font-medium text-foreground">Results finalized{challenge.finalizedAt ? ` on ${formatChallengeDate(challenge.finalizedAt)}` : ""}. Payouts are manual.</p>}</CardContent></Card>
      <Dialog open={editing} onOpenChange={value => { if (!action.isPending) setEditing(value); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Edit challenge</DialogTitle><DialogDescription>Changes save without publishing.</DialogDescription></DialogHeader><GlobalChallengeForm key={challenge.id} initial={challenge} pending={action.isPending} onSubmit={save} onCancel={() => setEditing(false)} /></DialogContent></Dialog>
      <AlertDialog open={!!confirm} onOpenChange={value => { if (!value && !busy) setConfirm(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm && confirmations[confirm].title}</AlertDialogTitle><AlertDialogDescription>{confirm && confirmations[confirm].description}</AlertDialogDescription></AlertDialogHeader>
        {confirm === "withdraw" && !canEnter && <p role="alert" className="text-sm text-destructive">{blockedText}</p>}
        {confirm === "withdraw" && entryFeedback?.kind === "error" && entryFeedback.operation === "withdraw" && <p role="alert" className="text-sm text-destructive">{entryFeedback.message}</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Keep as is</AlertDialogCancel><AlertDialogAction disabled={busy || (confirm === "withdraw" && !canEnter)} onClick={event => { event.preventDefault(); onConfirm(); }}>{busy ? "Working…" : confirm === "withdraw" && entryFeedback?.kind === "error" && entryFeedback.operation === "withdraw" ? "Try withdrawal again" : confirm && confirmations[confirm].button}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}