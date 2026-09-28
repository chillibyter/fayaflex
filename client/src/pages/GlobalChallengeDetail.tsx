import { useEffect, useState } from "react";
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
import { useGlobalChallenges, useGlobalChallenge, useGlobalChallengeAction, useMyTeams, type ChallengeInput } from "@/hooks/use-global-challenges";
import GlobalChallengeForm, { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";
import ChallengePrizeEligibility from "@/components/ChallengePrizeEligibility";

type ConfirmAction = "publish" | "cancel" | "delete" | "finalize" | "withdraw";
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
  const { toast } = useToast();
  const detail = useGlobalChallenge(id);
  const list = useGlobalChallenges();
  const action = useGlobalChallengeAction();
  const challenge = detail.data?.challenge;
  useEffect(() => {
    setTeamId(detail.data?.entry?.teamId ?? "individual");
  }, [detail.data?.entry?.teamId]);
  useEffect(() => {
    if (!challenge || challenge.status !== "published") return;
    const remaining = challengeEntryCutoff(challenge).getTime() - Date.now();
    if (remaining <= 0) { setNow(Date.now()); return; }
    const timer = setTimeout(() => setNow(Date.now()), remaining);
    return () => clearTimeout(timer);
  }, [challenge?.startDate, challenge?.registrationCutoffDate, challenge?.status]);
  const canManage = !!list.data?.canManage;
  const canEdit = canManage && !!challenge && (challenge.status === "draft" || (challenge.phase === "upcoming" && challenge.status === "published" && detail.data?.entriesCount === 0));
  const canEnter = !!challenge && challenge.status === "published" && now < challengeEntryCutoff(challenge).getTime();
  const teams = useMyTeams(!!canEnter);

  const send = (method: string, path: string, data: unknown | undefined, message: string, after?: () => void) => {
    action.mutate({ method, path: `/${id}${path}`, data }, {
      onSuccess: () => { toast({ title: message }); after?.(); },
      onError: (error: Error) => toast({ title: "Action failed", description: error.message, variant: "destructive" }),
    });
  };
  const onConfirm = () => {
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

  if (detail.isLoading || list.isLoading) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-6"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-52 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (detail.isError || list.isError || !detail.data) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-8"><Link href="/global-challenges" className="text-sm text-primary">Back to global challenges</Link><Card><CardContent className="space-y-3 py-8 text-center"><p>Could not load this challenge.</p><p className="text-sm text-muted-foreground">{((detail.error || list.error) as Error)?.message}</p><Button variant="outline" onClick={() => { detail.refetch(); list.refetch(); }}>Try again</Button></CardContent></Card></div>;
  if (!challenge) return null;
  const { entry, entriesCount, rules } = detail.data;
  const registrationText = challenge.registrationCutoffDate
    ? `through 6 October 2026 (closes 00:00 on ${formatChallengeDate(challenge.registrationCutoffDate)} SAST)`
    : `before ${formatChallengeDate(challenge.startDate)} SAST`;
  const finished = challenge.phase === "finalized";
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
      <ChallengePrizeEligibility detail={detail.data} canManage={canManage} pending={action.isPending} review={(activityId, effectiveAt, approved) => send("POST", "/activity-review", { activityId, effectiveAt, approved }, approved ? "Activity approved" : "Approval revoked")} />
      {canManage && <Card><CardHeader><CardTitle className="text-base">Owner controls</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-2 pt-0">
        {canEdit && <Button variant="outline" disabled={action.isPending} onClick={() => setEditing(true)}>Edit</Button>}
        {challenge.status === "draft" && <><Button disabled={action.isPending || challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0} onClick={() => setConfirm("publish")}>Publish</Button><Button variant="destructive" disabled={action.isPending} onClick={() => setConfirm("delete")}>Delete draft</Button></>}
        {challenge.status === "published" && challenge.phase !== "ended" && <Button variant="destructive" disabled={action.isPending} onClick={() => setConfirm("cancel")}>Cancel challenge</Button>}
        {challenge.status === "published" && challenge.phase === "ended" && <><Button disabled={action.isPending || detail.data.prizeEligibility?.eligible === false} onClick={() => setConfirm("finalize")}>Finalize results</Button><Button variant="destructive" disabled={action.isPending} onClick={() => setConfirm("cancel")}>Cancel challenge</Button></>}
        {challenge.status === "draft" && (challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0) && <p className="w-full text-xs text-muted-foreground">Set positive team and individual prizes to publish.</p>}
        {challenge.status === "published" && challenge.phase === "upcoming" && entriesCount > 0 && <p className="w-full text-xs text-muted-foreground">Editing is locked because participants have entered.</p>}
      </CardContent></Card>}
      {canEnter && <Card><CardHeader><CardTitle className="text-base">{entry ? "Your entry" : "Enter the challenge"}</CardTitle></CardHeader><CardContent className="space-y-3 pt-0">
         {entry ? <><p className="text-sm">You're entered{entry.teamId ? ` with ${teams.data?.find(t => t.id === entry.teamId)?.name ?? "your team"}` : " as an individual"}. You can change your team or withdraw {registrationText}.</p><div className="flex flex-col gap-2 sm:flex-row"><Select value={teamId} onValueChange={setTeamId} disabled={teams.isLoading || teams.isError || action.isPending}><SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Choose entry" /></SelectTrigger><SelectContent><SelectItem value="individual">Individual only</SelectItem>{teams.data?.map(team => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}</SelectContent></Select><Button variant="outline" disabled={action.isPending || teams.isLoading || teams.isError || (entry.teamId ?? "individual") === teamId} onClick={() => send("POST", "/enter", { teamId: teamId === "individual" ? null : teamId }, "Team choice updated")}>Update team</Button><Button variant="outline" disabled={action.isPending} onClick={() => setConfirm("withdraw")}>Withdraw entry</Button></div>{teams.isError && <p className="text-sm text-destructive">Could not load your teams. <Button variant="ghost" className="h-auto p-0 underline" onClick={() => teams.refetch()}>Try again</Button></p>}</>
           : <><p className="text-sm text-muted-foreground">Enter {registrationText}. Join individually or represent a team you belong to.</p><div className="flex flex-col gap-2 sm:flex-row"><Select value={teamId} onValueChange={setTeamId} disabled={teams.isLoading || teams.isError || action.isPending}><SelectTrigger className="w-full sm:w-64"><SelectValue placeholder="Choose entry" /></SelectTrigger><SelectContent><SelectItem value="individual">Individual only</SelectItem>{teams.data?.map(team => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}</SelectContent></Select><Button disabled={action.isPending || teams.isLoading || teams.isError} onClick={() => send("POST", "/enter", { teamId: teamId === "individual" ? null : teamId }, "You're entered")}>{action.isPending ? "Entering…" : "Enter challenge"}</Button></div>{teams.isError && <p className="text-sm text-destructive">Could not load your teams. <Button variant="ghost" className="h-auto p-0 underline" onClick={() => teams.refetch()}>Try again</Button></p>}</>}
      </CardContent></Card>}
       {challenge.status === "published" && <p className="text-sm text-muted-foreground">{entriesCount} {entriesCount === 1 ? "person has" : "people have"} entered. {canEnter ? `Entry, withdrawal and team choice remain open ${registrationText}.` : "Entry, withdrawal and team choice are closed; the registered team denominator is frozen."}</p>}
      <div className="grid gap-4 md:grid-cols-2">
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Users className="h-5 w-5 text-primary" /> Team {finished ? "results" : "standings"}</CardTitle></CardHeader><CardContent className="space-y-2 pt-0">{standings.length ? standings.map(row => <div key={row.teamId} className="flex items-center gap-3 border-b py-3 last:border-0"><span className="w-7 text-sm font-bold text-primary">#{row.rank}</span><div className="min-w-0 flex-1"><p className="truncate font-semibold">{row.name}</p><p className="text-xs text-muted-foreground">{row.memberCount} registered {row.memberCount === 1 ? "member" : "members"} · {row.calories.toLocaleString()} total cal</p></div><span className="text-right font-semibold">{row.averageCalories.toLocaleString()}<span className="block text-xs font-normal text-muted-foreground">avg cal</span></span></div>) : <p className="py-5 text-sm text-muted-foreground">No team scores yet.</p>}</CardContent></Card>
        <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Flame className="h-5 w-5 text-primary" /> Individual {finished ? "results" : "standings"}</CardTitle></CardHeader><CardContent className="space-y-2 pt-0">{individuals.length ? individuals.map(row => <div key={row.userId} className="flex items-center gap-3 border-b py-3 last:border-0"><span className="w-7 text-sm font-bold text-primary">#{row.rank}</span><p className="min-w-0 flex-1 truncate font-semibold">{row.name}</p><span className="font-semibold">{row.calories.toLocaleString()} <span className="text-xs font-normal text-muted-foreground">cal</span></span></div>) : <p className="py-5 text-sm text-muted-foreground">No individual scores yet.</p>}</CardContent></Card>
      </div>
      {finished && challenge.results && <Card><CardHeader><CardTitle className="text-lg">Prize allocation</CardTitle></CardHeader><CardContent className="grid gap-4 pt-0 text-sm sm:grid-cols-2"><div><p className="font-semibold">Team prize</p><p className="mt-1 text-muted-foreground">{prizeSummary("teamPrize")}</p></div><div><p className="font-semibold">Individual prize</p><p className="mt-1 text-muted-foreground">{prizeSummary("individualPrize")}</p></div><p className="sm:col-span-2 text-xs text-muted-foreground">Ties split the prize equally. Cash payout is arranged manually after owner review.</p></CardContent></Card>}
      <Card><CardHeader><CardTitle className="flex items-center gap-2 text-lg"><Crown className="h-5 w-5 text-primary" /> How it works</CardTitle></CardHeader><CardContent className="space-y-3 pt-0 text-sm text-muted-foreground"><ul className="list-disc space-y-2 pl-5">{rules.map((rule, index) => <li key={index}>{rule}</li>)}</ul><p>Team rank is based on average calories per registered member, including members with zero calories. Individual rank uses total calories. Daily calories are capped to avoid duplicate activity counting.</p><p>Only positive scores can win. Tied winners split the relevant prize equally. Results are subject to owner review; cash payouts are handled manually.</p>{challenge.phase === "ended" && <p className="font-medium text-foreground">Challenge ended. Standings are awaiting owner review and finalization.</p>}{finished && <p className="font-medium text-foreground">Results finalized{challenge.finalizedAt ? ` on ${formatChallengeDate(challenge.finalizedAt)}` : ""}. Payouts are manual.</p>}</CardContent></Card>
      <Dialog open={editing} onOpenChange={value => { if (!action.isPending) setEditing(value); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Edit challenge</DialogTitle><DialogDescription>Changes save without publishing.</DialogDescription></DialogHeader><GlobalChallengeForm key={challenge.id} initial={challenge} pending={action.isPending} onSubmit={save} onCancel={() => setEditing(false)} /></DialogContent></Dialog>
      <AlertDialog open={!!confirm} onOpenChange={value => { if (!value && !action.isPending) setConfirm(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm && confirmations[confirm].title}</AlertDialogTitle><AlertDialogDescription>{confirm && confirmations[confirm].description}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel disabled={action.isPending}>Keep as is</AlertDialogCancel><AlertDialogAction disabled={action.isPending} onClick={event => { event.preventDefault(); onConfirm(); }}>{action.isPending ? "Working…" : confirm && confirmations[confirm].button}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </div>
  );
}