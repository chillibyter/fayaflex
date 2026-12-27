import { DiscoveryVisit, discoverySource, challengeSection } from "@/lib/challenge-discovery";
import { useLocationProperty } from "wouter/use-browser-location";
import { useEffect, useMemo, useRef, useState } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { challengeEntryCutoff, challengeJoinCutoff, challengeJoinCutoffDate } from "@shared/globalChallenge";
import { isDecemberChallenge, DECEMBER_VERIFICATION_CONFIRMATION } from "@shared/decemberChallenge";
import { Link, useParams, useLocation } from "wouter";
import { Flag, Footprints, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useGlobalChallenges, useGlobalChallenge, useGlobalChallengeAction, useMyTeams, type ChallengeInput, type ChallengeDetails } from "@/hooks/use-global-challenges";
import GlobalChallengeForm, { formatChallengeDate } from "@/components/GlobalChallengeForm";
import ChallengePrizeEligibility from "@/components/ChallengePrizeEligibility";
import ChallengeExperience from "@/components/ChallengeExperience";
import ChallengeViewToggle from "@/components/ChallengeViewToggle";
import ChallengeResultScreen from "@/components/ChallengeResultScreen";
import ShareChallengeCard from "@/components/ShareChallengeCard";
import { useAuth } from "@/hooks/use-auth";
import { useChallengeView } from "@/hooks/use-challenge-view";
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
  withdraw: { title: "Withdraw your entry?", description: "You will leave this challenge and your selected team entry. You can enter again while the challenge is open, but after it starts a new entry is final.", button: "Withdraw" },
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
  const [resultTab, setResultTab] = useState("individuals");
  const { user, error: authError, isLoading: authLoading } = useAuth();
  const authFetching = useIsFetching({ queryKey: ["/api/auth/user"], exact: true }) > 0;
  const entryLock = useRef(false);
  const hash = useLocationProperty(() => window.location.hash, () => "");
  const visit = useMemo(() => ({
    journey: new DiscoveryVisit(),
    source: discoverySource(window.history.state, window.location.hash),
    destination: challengeSection(window.location.hash) ?? "detail",
  }), [id, user?.id]);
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
    setResultTab("individuals");
    setEditing(false);
    setConfirm(null);
  }, [id, user?.id]);
  useEffect(() => {
    if (!challenge || challenge.status !== "published") return;
    // Wake at the next cutoff: team changes freeze at the start, new entries at the end.
    const cutoff = [challengeEntryCutoff(challenge).getTime(), challengeJoinCutoff(challenge).getTime()].find(t => t > now)
      ?? challengeJoinCutoff(challenge).getTime();
    const remaining = cutoff - Date.now();
    if (remaining <= 0) {
      if (now < cutoff) setNow(Date.now());
      return;
    }
    // Long-future challenges must not overflow the browser's timeout limit.
    const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [id, challenge?.startDate, challenge?.endDate, challenge?.registrationCutoffDate, challenge?.status, now]);
  const canManage = !!list.data?.canManage;
  const { ownerView, setOwnerView } = useChallengeView(canManage, list.data?.currentUserId);
  const canEdit = canManage && !!challenge && (challenge.status === "draft" || (challenge.phase === "upcoming" && challenge.status === "published" && detail.data?.entriesCount === 0));
  // Withdrawal and team changes close at the start; new entries stay open until the challenge ends.
  const canChange = !!challenge && challenge.status === "published" && now < challengeEntryCutoff(challenge).getTime();
  const canJoin = !!challenge && challenge.status === "published" && now < challengeJoinCutoff(challenge).getTime();
  const canEnter = canChange || (canJoin && !detail.data?.entry);
  const teams = useMyTeams(!!canEnter);
  const busy = action.isPending || pendingEntry !== null;
  const role = canManage || user?.isPlatformOwner ? "owner" : "participant";
  const entryStatus = detail.data?.entry ? "entered" : "not_entered";
  const ready = !authLoading && !authFetching && !authError && !!user?.id &&
    !detail.isError && !list.isError && !detail.isFetching && !list.isFetching &&
    list.data?.currentUserId === user.id && challenge?.id === id && !!detail.data &&
    (detail.data.entry === null || detail.data.entry?.userId === user.id) &&
    (challenge.status !== "draft" || ownerView);
  const trackBoard = (method: "anchor" | "shortcut" | "category") => {
    if (challenge?.status !== "published" && challenge?.status !== "finalized") return;
    trackEvent("global_challenge_standings_opened", {
      location: "challenge_detail", role, source: visit.source, destination: visit.destination, method,
      entry_status: entryStatus, board: challenge.status === "finalized" ? "final" : "live",
    });
  };
  const onBoardCategory = () => {
    if (visit.journey.open("category")) trackBoard("category");
  };
  function focusSection(section: "join" | "standings") {
    const target = document.getElementById(section);
    if (!target) return false;
    if (section === "standings" && !target.querySelector('[role="tablist"]')) return false;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ block: "start" });
    return true;
  }
  useEffect(() => {
    if (!ready || !visit.journey.view()) return;
    trackEvent("global_challenge_viewed", {
      location: "challenge_detail", role, source: visit.source, destination: visit.destination,
      entry_status: entryStatus, registration: canEnter ? "open" : "closed",
    });
  }, [ready, visit, role, entryStatus, canEnter]);
  useEffect(() => {
    if (!ready) return;
    const frame = requestAnimationFrame(() => {
      if (window.location.hash === hash && visit.journey.navigate(hash, focusSection)) trackBoard("anchor");
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, visit, hash, role, entryStatus, challenge?.status, challenge?.results]);

  const changeEntry = async (operation: EntryOperation) => {
    if (entryLock.current || action.isPending || !challenge) return;
    // Recheck the real clock on submission, including confirmation-dialog retries.
    const cutoff = operation === "enter" ? challengeJoinCutoff(challenge) : challengeEntryCutoff(challenge);
    if (challenge.status !== "published" || Date.now() >= cutoff.getTime()) {
      setNow(Date.now());
      setEntryFeedback({ operation, kind: "error", message: operation === "enter"
        ? "Entries are closed for this challenge."
        : "Team changes and withdrawal closed when the challenge started." });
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
      role, source: visit.source, destination: visit.destination,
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
      if (result?.challenge?.id !== id || !Object.prototype.hasOwnProperty.call(result, "entry") ||
        (operation === "withdraw" ? result.entry !== null : !result.entry || result.entry.userId !== user?.id || result.entry.teamId !== (teamId === "individual" ? null : teamId))) {
        throw new Error("Entry confirmation unavailable");
      }
      const queryKey = [`/api/global-challenges/${id}`, user?.id];
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData(queryKey, result);
      const message = operation === "enter"
        ? "You're entered. Next, log an activity or connect a health device to build your score."
        : operation === "update" ? "Team choice updated. Your individual entry is still active."
        : "Entry withdrawn. You can enter again while the challenge is open.";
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
    const data = current === "finalize" && challenge && isDecemberChallenge(challenge)
      ? { healthSourcesVerified: true } : undefined;
    send(method, path, data, message, () => { setConfirm(null); if (current === "delete") navigate("/global-challenges"); });
  };
  const save = (data: ChallengeInput) => send("PATCH", "", data, "Challenge updated", () => setEditing(false));

  if (authLoading || authFetching || detail.isLoading || list.isLoading ||
    (challenge?.status === "finalized" && (detail.isFetching || list.isFetching))) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-6" aria-busy="true"><p role="status" className="text-sm text-muted-foreground">Loading challenge and entry status…</p><Skeleton className="h-10 w-2/3" /><Skeleton className="h-52 w-full" /><Skeleton className="h-64 w-full" /></div>;
  if (authError || !user?.id || detail.isError || list.isError || !detail.data ||
    list.data?.currentUserId !== user.id || challenge?.id !== id) return <div className="mx-auto max-w-screen-lg space-y-4 px-4 py-8"><Link href="/global-challenges" className="text-sm text-primary">Back to global challenges</Link><Card><CardContent className="space-y-3 py-8 text-center"><p role="alert">Could not load this challenge or confirm your entry status.</p><p className="text-sm text-muted-foreground">Entry actions are unavailable until the challenge loads. Your existing entry has not been changed.</p><Button variant="outline" disabled={detail.isFetching || list.isFetching} onClick={() => { if (authError || !user?.id) void queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] }); detail.refetch(); list.refetch(); }}>{detail.isFetching || list.isFetching ? "Retrying…" : "Try again"}</Button></CardContent></Card></div>;
  if (!challenge) return null;
  if (canManage && !ownerView && challenge.status === "draft") return <div className="faya-intuitive"><div className="fi-container py-6">
    <ChallengeViewToggle ownerView={ownerView} onChange={setOwnerView} />
    <section className="fi-card"><h1 className="text-2xl font-bold">This draft is not visible in normal view</h1><p className="fi-body">Switch to owner view to manage it, or return to published challenges.</p><Link href="/global-challenges" className="fi-back">All global challenges</Link></section>
  </div></div>;
  const { entry, entriesCount } = detail.data;
  const registrationText = challenge.registrationCutoffDate
    ? `through 6 October 2026 (closes 00:00 on ${formatChallengeDate(challenge.registrationCutoffDate)} SAST)`
    : `before ${formatChallengeDate(challenge.startDate)} SAST`;
  const joinClosesText = `before the challenge ends (entries close 00:00 on ${formatChallengeDate(challengeJoinCutoffDate(challenge))} SAST)`;
  const blockedText = challenge.status === "draft" ? "This challenge is a draft. Entry opens only after the owner publishes it."
    : challenge.status === "cancelled" ? "This challenge was cancelled. Entry, team changes and withdrawal are unavailable."
    : challenge.status === "finalized" ? "Results are finalized. Entry, team changes and withdrawal are closed."
    : canJoin ? "The challenge has started. Team changes and withdrawal are closed."
    : "Registration is closed. Entry, team changes and withdrawal are no longer available.";
  const viewToggle = canManage && <ChallengeViewToggle ownerView={ownerView} onChange={setOwnerView} disabled={busy || editing || !!confirm} />;
  const eligibility = <ChallengePrizeEligibility detail={detail.data} canManage={ownerView} pending={busy} review={(activityId, effectiveAt, approved) => send("POST", "/activity-review", { activityId, effectiveAt, approved }, approved ? "Activity approved" : "Approval revoked")} />;
  const owner = ownerView && <Card><CardHeader><span className="fi-kicker">Only you can see this</span><CardTitle className="text-base">Owner controls</CardTitle></CardHeader><CardContent className="flex flex-wrap gap-2 pt-0">
        {canEdit && <Button variant="outline" disabled={busy} onClick={() => setEditing(true)}>Edit</Button>}
        {challenge.status === "draft" && <><Button disabled={busy || challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0} onClick={() => setConfirm("publish")}>Publish</Button><Button variant="destructive" disabled={busy} onClick={() => setConfirm("delete")}>Delete draft</Button></>}
        {challenge.status === "published" && challenge.phase !== "ended" && <Button variant="destructive" disabled={busy} onClick={() => setConfirm("cancel")}>Cancel challenge</Button>}
        {challenge.status === "published" && challenge.phase === "ended" && <><Button disabled={busy || detail.data.prizeEligibility?.eligible === false} onClick={() => setConfirm("finalize")}>Finalize results</Button><Button variant="destructive" disabled={busy} onClick={() => setConfirm("cancel")}>Cancel challenge</Button></>}
        {challenge.status === "draft" && (challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0) && <p className="w-full text-xs text-muted-foreground">Set positive team and individual prizes to publish.</p>}
        {challenge.status === "published" && challenge.phase === "upcoming" && entriesCount > 0 && <p className="w-full text-xs text-muted-foreground">Editing is locked because participants have entered.</p>}
        {challenge.status === "finalized" && <p className="text-sm text-muted-foreground">Results are locked. Cash payout is arranged manually after owner review.</p>}
      </CardContent></Card>;
  if (challenge.status === "finalized") return <ChallengeResultScreen
    detail={detail.data} userId={user.id} viewToggle={viewToggle} owner={owner}
    tab={resultTab} onTabChange={tab => { setResultTab(tab); onBoardCategory(); }} retrying={detail.isFetching || list.isFetching}
    retry={() => { void detail.refetch(); void list.refetch(); }} />;
  return (
    <>
    <ChallengeExperience detail={detail.data} onBoardCategory={onBoardCategory}
      viewToggle={viewToggle} eligibility={eligibility} allocation={null} owner={owner}>
      <Card id="join" tabIndex={-1} className="fi-card fi-action fi-entry-card scroll-mt-4" data-testid="challenge-entry-journey" aria-busy={pendingEntry !== null}><CardHeader><div className="fi-action-head"><span className="fi-icon-tile"><Flag size={21} /></span><div><span className="fi-kicker">Your next step</span><CardTitle className="text-2xl">{entry ? "Your entry" : canEnter ? "Find your place in the challenge" : "Entry unavailable"}</CardTitle></div></div></CardHeader><CardContent className="space-y-3 pt-0">
        {entry && <p className="text-sm">You're entered{entry.teamId ? ` with ${teams.data?.find(t => t.id === entry.teamId)?.name ?? "your team"}` : " as an individual"}. {canChange ? `You can change your team or withdraw ${registrationText}.` : "Your registered choice is locked."}</p>}
        {entryFeedback && <p role={entryFeedback.kind === "error" ? "alert" : "status"} className={`text-sm ${entryFeedback.kind === "error" ? "text-destructive" : "font-medium"}`}>{entryFeedback.message}</p>}
        {pendingEntry && <p role="status" className="text-sm text-muted-foreground">{pendingEntry === "enter" ? "Submitting your entry…" : pendingEntry === "update" ? "Saving your team choice…" : "Withdrawing your entry…"} Please wait for confirmation.</p>}
        {!canEnter ? <><p role="status" className="text-sm text-muted-foreground">{blockedText}</p><p className="text-sm text-muted-foreground">{challenge.status === "draft" ? "Check back after publication for entry details." : "You can still review the standings and challenge rules below."}</p></>
          : <>
            {!entry && <p className="text-sm text-muted-foreground">{canChange
              ? `Enter ${joinClosesText}. You can change your team or withdraw ${registrationText}.`
              : `The challenge has started, but you can still enter ${joinClosesText}. Every challenge day counts. Your entry and team choice will be final once you enter.`} Join individually or represent an active team you belong to. A team choice also keeps you in the individual competition.</p>}
            {teams.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading your eligible teams before you can choose an entry…</p>}
            {teams.isError && <div role="alert" className="space-y-2 text-sm text-destructive"><p>Could not load your teams. Entry and team changes are unavailable until your teams load.</p><Button variant="outline" size="sm" disabled={teams.isFetching} onClick={() => teams.refetch()}>{teams.isFetching ? "Retrying teams…" : "Retry loading teams"}</Button></div>}
            {!teams.isLoading && !teams.isError && !teams.data?.length && <p className="text-sm text-muted-foreground">You don't belong to an eligible team yet. You can enter individually now, or <Link href="/teams" className="text-primary underline">join a team</Link> before choosing it here.</p>}
            <div className="fi-options" role="group" aria-label="Choose how to enter">
              <button type="button" className="fi-option" aria-pressed={teamId === "individual"} disabled={teams.isLoading || teams.isError || busy} onClick={() => { setTeamId("individual"); setEntryFeedback(null); }}><span className="fi-option-icon"><Footprints size={20} /></span><span><strong>Just me</strong><small>Compete in individual standings.</small></span></button>
              <button type="button" className="fi-option" aria-pressed={teamId !== "individual"} disabled={teams.isLoading || teams.isError || busy || !teams.data?.length} onClick={() => { if (teamId === "individual" && teams.data?.[0]) setTeamId(teams.data[0].id); setEntryFeedback(null); }}><span className="fi-option-icon"><Users size={20} /></span><span><strong>With my team</strong><small>Count for your team and yourself.</small></span></button>
            </div>
            <div className="flex flex-col gap-2">
              <Select value={teamId} onValueChange={value => { setTeamId(value); setEntryFeedback(null); }} disabled={teams.isLoading || teams.isError || busy}>
                <SelectTrigger aria-label="Entry type or team" className="fi-select"><SelectValue placeholder="Choose entry" /></SelectTrigger>
                <SelectContent><SelectItem value="individual">Individual only</SelectItem>{teams.data?.map(team => <SelectItem key={team.id} value={team.id}>{team.name}</SelectItem>)}</SelectContent>
              </Select>
              {entry
                ? <><Button variant="outline" disabled={busy || teams.isLoading || teams.isError || (entry.teamId ?? "individual") === teamId} onClick={() => void changeEntry("update")}>{pendingEntry === "update" ? "Updating…" : entryFeedback?.kind === "error" && entryFeedback.operation === "update" ? "Try update again" : "Update team"}</Button><Button variant="outline" disabled={busy} onClick={() => { setEntryFeedback(null); setConfirm("withdraw"); }}>Withdraw entry</Button></>
                : <Button className="fi-button full" disabled={busy || teams.isLoading || teams.isError} onClick={() => void changeEntry("enter")}>{pendingEntry === "enter" ? "Entering…" : entryFeedback?.kind === "error" && entryFeedback.operation === "enter" ? "Try entry again" : "Enter challenge"}</Button>}
            </div>
          </>}
        {entryFeedback?.kind === "error" && <Button variant="outline" size="sm" disabled={busy || detail.isFetching} onClick={() => { detail.refetch(); teams.refetch(); }}>{detail.isFetching ? "Refreshing entry…" : "Refresh entry status"}</Button>}
        {challenge.status === "published" && <Button variant="outline" className="w-full" onClick={() => {
          if (focusSection("standings") && visit.journey.open("shortcut")) trackBoard("shortcut");
        }}>View standings</Button>}
        {entry && challenge.status === "published" && <div className="space-y-2 border-t pt-3">{challenge.phase === "ended"
          ? <p className="text-sm font-medium">Next: review the standings below while the owner reviews and finalizes results. New activity will not count for this ended challenge.</p>
          : <><p className="text-sm font-medium">Next: build your score during the challenge window.</p><div className="flex flex-wrap gap-3 text-sm"><Link href="/track?tab=manual" className="text-primary underline">Log an activity</Link><Link href="/track?tab=devices" className="text-primary underline">Connect a health device</Link></div><p className="text-xs text-muted-foreground">Only eligible activity within the challenge dates counts. Review the rules below.</p></>}</div>}
      </CardContent></Card>
       {challenge.status === "published" && <ShareChallengeCard challenge={challenge} />}
       {challenge.status === "published" && <p className="text-sm text-muted-foreground">{entriesCount} {entriesCount === 1 ? "person has" : "people have"} entered. {canChange ? `Entry, withdrawal and team choice remain open ${registrationText}. New entries stay open ${joinClosesText}.` : canJoin ? `New entries stay open ${joinClosesText}. Withdrawal and team changes are closed.` : "Entry, withdrawal and team choice are closed; the registered team denominator is frozen."}</p>}
    </ChallengeExperience>
      <Dialog open={editing} onOpenChange={value => { if (!action.isPending) setEditing(value); }}><DialogContent className="max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Edit challenge</DialogTitle><DialogDescription>Changes save without publishing.</DialogDescription></DialogHeader><GlobalChallengeForm key={challenge.id} initial={challenge} pending={action.isPending} onSubmit={save} onCancel={() => setEditing(false)} /></DialogContent></Dialog>
      <AlertDialog open={!!confirm} onOpenChange={value => { if (!value && !busy) setConfirm(null); }}><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{confirm && confirmations[confirm].title}</AlertDialogTitle><AlertDialogDescription>{confirm === "finalize" && isDecemberChallenge(challenge) ? DECEMBER_VERIFICATION_CONFIRMATION : confirm && confirmations[confirm].description}</AlertDialogDescription></AlertDialogHeader>
        {confirm === "withdraw" && !canEnter && <p role="alert" className="text-sm text-destructive">{blockedText}</p>}
        {confirm === "withdraw" && entryFeedback?.kind === "error" && entryFeedback.operation === "withdraw" && <p role="alert" className="text-sm text-destructive">{entryFeedback.message}</p>}
        <AlertDialogFooter><AlertDialogCancel disabled={busy}>Keep as is</AlertDialogCancel><AlertDialogAction disabled={busy || (confirm === "withdraw" && !canEnter)} onClick={event => { event.preventDefault(); onConfirm(); }}>{busy ? "Working…" : confirm === "withdraw" && entryFeedback?.kind === "error" && entryFeedback.operation === "withdraw" ? "Try withdrawal again" : confirm && confirmations[confirm].button}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
    </>
  );
}