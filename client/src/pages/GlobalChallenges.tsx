import { useEffect, useRef, useState } from "react";
import { challengeJoinCutoff, challengeJoinCutoffDate } from "@shared/globalChallenge";
import { Link, useLocation } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays, ChevronRight, Globe2, Plus, Trophy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useGlobalChallenges, useGlobalChallengeAction, type ChallengeInput } from "@/hooks/use-global-challenges";
import GlobalChallengeForm, { formatChallengeDate, formatRand } from "@/components/GlobalChallengeForm";
import PrizePushReminderCard, { DECEMBER_JOIN_PUSH } from "@/components/PrizePushReminderCard";
import TimelineAnnouncementCard from "@/components/TimelineAnnouncementCard";
import BoxingCorrectionCard from "@/components/BoxingCorrectionCard";
import { useAuth } from "@/hooks/use-auth";
import { trackEvent } from "@/lib/analytics";
import ChallengeViewToggle from "@/components/ChallengeViewToggle";
import { useChallengeView } from "@/hooks/use-challenge-view";
import "@/components/challenge-experience.css";
import "@/components/challenge-experience-hero.css";
import "./global-challenges-list.css";
import { campaignErrorGuidance, normalizeSmtpCategory, smtpGuidance } from "@shared/campaignSmtp";

type OctoberCampaign = {
  id: string;
  subject: string;
  scheduledAt: string;
  expiresAt: string;
  status: string;
  enabled: boolean;
  environment: string;
  counts: { pending: number; sending: number; sent: number; failed: number; uncertain: number; suppressed: number };
  retryCounts: { pending: number; sending: number; sent: number; uncertain: number; suppressed: number; failed: number; blocked: number };
  latestRetry: { status: string; errorCode: string | null; errorCategory?: string | null; smtpResponseCode: number | null; finishedAt: string | null } | null;
  latestDeliveryError?: { category: string | null; finishedAt: string | null } | null;
  recovery: { eligibleCount: number; historyCount: number; inFlight: boolean; ambiguous: boolean };
  lastError: string | null;
};

function CampaignMailError({ title, category }: { title: string; category: unknown }) {
  const guidance = smtpGuidance[normalizeSmtpCategory(category)];
  return <div role="status" className="space-y-1 text-xs text-destructive">
    <p className="font-medium">{title}: {guidance.label}.</p>
    <p>{guidance.nextStep}</p>
    <p>This explanation does not authorize a resend. Existing consent, review and recovery restrictions still apply.</p>
  </div>;
}

function OctoberCampaignStatusCard() {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRetry, setConfirmRetry] = useState(false);
  const [confirmRecovery, setConfirmRecovery] = useState(false);
  const [recoveryResult, setRecoveryResult] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const campaign = useQuery<OctoberCampaign>({
    queryKey: ["/api/email-campaigns/october-announcement"],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/email-campaigns/october-announcement");
      return response.json();
    },
    refetchInterval: 30000,
  });
  const cancel = useMutation({
    mutationFn: () => apiRequest("POST", "/api/email-campaigns/october-announcement/cancel"),
    onSuccess: async () => {
      setConfirmCancel(false);
      await queryClient.invalidateQueries({ queryKey: ["/api/email-campaigns/october-announcement"] });
    },
  });
  const retry = useMutation({
    mutationFn: () => apiRequest("POST", "/api/email-campaigns/october-announcement/retry-uncertain",
      { confirmation: "I ACCEPT THE DUPLICATE EMAIL RISK" }),
    onSuccess: async () => {
      setConfirmRetry(false);
      await queryClient.invalidateQueries({ queryKey: ["/api/email-campaigns/october-announcement"] });
    },
  });
  const recovery = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/email-campaigns/october-announcement/recover-retry-batch",
        { confirmation: "I AUTHORIZE THE BLOCKED OCTOBER RETRY RECOVERY" });
      return response.json() as Promise<{ queued: number; status: string }>;
    },
    onSuccess: async result => {
      setConfirmRecovery(false);
      setRecoveryResult(`${result.queued} retries queued (${result.status.replace(/_/g, " ")}).`);
      await queryClient.invalidateQueries({ queryKey: ["/api/email-campaigns/october-announcement"] });
    },
  });

  if (campaign.isLoading) return <Card><CardContent className="py-4 text-sm text-muted-foreground">Loading October campaign status…</CardContent></Card>;
  if (campaign.isError || !campaign.data) return <Card><CardContent className="space-y-2 py-4 text-sm"><p>October campaign status could not be loaded.</p><p className="text-muted-foreground">{(campaign.error as Error)?.message || "No campaign status was returned."}</p><Button variant="outline" size="sm" onClick={() => campaign.refetch()}>Try again</Button></CardContent></Card>;

  const data = campaign.data;
  const terminal = ["completed", "cancelled", "expired", "failed"].includes(data.status.toLowerCase());
  const cancelDisabled = data.environment !== "production" || data.status === "awaiting_publish" || terminal || cancel.isPending;
  const scheduled = new Intl.DateTimeFormat("en-ZA", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Johannesburg",
  }).format(new Date(data.scheduledAt));

  return (
    <>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">October announcement campaign</h2>
            <Badge variant={data.status === "awaiting_publish" || !data.enabled ? "secondary" : "outline"} className="capitalize">{data.status.replace(/_/g, " ")}</Badge>
          </div>
          {data.status === "awaiting_publish" && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Awaiting publish — this campaign is not live and will not send.</p>}
          {data.environment === "production" && !data.enabled && <p className="text-sm font-medium text-muted-foreground">Campaign sending is disabled in production.</p>}
          {new Date() > new Date(data.expiresAt) && <p className="text-sm text-amber-700 dark:text-amber-400">The original campaign window has expired. Retrying is not permitted; queued retries will fail without sending.</p>}
          <p className="text-sm text-muted-foreground">Audience: all registered members, excluding unsubscribes.</p>
          <p className="text-sm"><span className="text-muted-foreground">Scheduled:</span> {scheduled} SAST</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Pending {data.counts.pending}</span><span>Sending {data.counts.sending}</span>
            <span>Accepted by mail server {data.counts.sent}</span><span>Failed {data.counts.failed}</span>
            <span>Needs review {data.counts.uncertain}</span><span>Suppressed {data.counts.suppressed}</span>
          </div>
          <div className="text-xs text-muted-foreground">
            Owner-authorized retries (original delivery records remain unchanged):
            {" "}Queued {data.retryCounts.pending}, sending {data.retryCounts.sending}, accepted {data.retryCounts.sent},
            uncertain {data.retryCounts.uncertain}, suppressed {data.retryCounts.suppressed},
            failed {data.retryCounts.failed}, batch stopped {data.retryCounts.blocked}.
          </div>
          <p className="text-xs text-muted-foreground">Accepted means Zoho accepted the message for processing, not that it reached an inbox. Uncertain outcomes are never resent automatically.</p>
          {data.latestDeliveryError && <CampaignMailError title="Latest original email issue" category={data.latestDeliveryError.category} />}
          {data.latestRetry?.errorCode && <CampaignMailError title="Latest retry issue" category={data.latestRetry.errorCategory} />}
          <p className="text-xs text-muted-foreground">Retry recovery: {data.recovery.eligibleCount} eligible; {data.recovery.historyCount} prior outcomes preserved in recovery history.</p>
          {data.recovery.ambiguous && <p className="text-xs text-destructive">An ambiguous retry outcome requires separate review; recovery is unavailable.</p>}
          {recoveryResult && <p role="status" className="text-sm">{recoveryResult}</p>}
          {recovery.isError && <p role="alert" className="text-sm text-destructive">Recovery failed: {(recovery.error as Error).message}</p>}
          <Button variant="outline" size="sm"
            disabled={!data.enabled || data.environment !== "production" || ["cancelled", "expired"].includes(data.status) ||
              new Date() < new Date(data.scheduledAt) || new Date() > new Date(data.expiresAt) ||
              !data.recovery.eligibleCount || data.recovery.inFlight || data.recovery.ambiguous || recovery.isPending}
            onClick={() => setConfirmRecovery(true)}>Recover blocked retry batch ({data.recovery.eligibleCount})</Button>
          {data.lastError && <p className="text-sm text-destructive">{campaignErrorGuidance(data.lastError)}</p>}
          {retry.isError && <p role="alert" className="text-sm text-destructive">Retry could not be queued: {(retry.error as Error).message}</p>}
          <Button variant="outline" size="sm" disabled={!data.enabled || terminal && data.status !== "completed" || new Date() > new Date(data.expiresAt) || !data.counts.uncertain || retry.isPending}
            onClick={() => setConfirmRetry(true)}>Retry uncertain emails once</Button>
          {cancel.isError && <p role="alert" className="text-sm text-destructive">Campaign could not be cancelled: {(cancel.error as Error).message}</p>}
          <Button variant="outline" size="sm" disabled={cancelDisabled} onClick={() => setConfirmCancel(true)}>Cancel campaign</Button>
        </CardContent>
      </Card>
      <Dialog open={confirmCancel} onOpenChange={value => { if (!cancel.isPending) setConfirmCancel(value); }}>
        <DialogContent className="gc-list-dialog">
          <DialogHeader><DialogTitle>Cancel October campaign?</DialogTitle><DialogDescription>This permanently cancels the persisted campaign. It cannot be resumed.</DialogDescription></DialogHeader>
          <div className="flex justify-end gap-2"><Button variant="outline" disabled={cancel.isPending} onClick={() => setConfirmCancel(false)}>Keep campaign</Button><Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Confirm cancellation</Button></div>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmRetry} onOpenChange={value => { if (!retry.isPending) setConfirmRetry(value); }}>
        <DialogContent className="gc-list-dialog">
          <DialogHeader><DialogTitle>Retry uncertain October emails?</DialogTitle>
            <DialogDescription>These messages may already have arrived even though delivery could not be confirmed. Retrying can send duplicate emails. Only existing uncertain originals are eligible, at most once each. Sending is paced to one per minute and stops if the mail server fails. This cannot be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2"><Button variant="outline" disabled={retry.isPending} onClick={() => setConfirmRetry(false)}>Do not retry</Button><Button variant="destructive" disabled={retry.isPending} onClick={() => retry.mutate()}>I accept duplicate risk — queue retries</Button></div>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmRecovery} onOpenChange={value => { if (!recovery.isPending) setConfirmRecovery(value); }}>
        <DialogContent className="gc-list-dialog">
          <DialogHeader><DialogTitle>Restart blocked October email retries?</DialogTitle>
            <DialogDescription>Requeue up to {data.recovery.eligibleCount} retries: never-attempted blocked rows and definitive 5xx message rejections only. Accepted, stale and ambiguous attempts will not be resent. Previous outcomes are preserved in an audit history. The worker sends at most one per minute and stops on another SMTP problem.</DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2"><Button variant="outline" disabled={recovery.isPending} onClick={() => setConfirmRecovery(false)}>Keep stopped</Button><Button variant="destructive" disabled={recovery.isPending} onClick={() => recovery.mutate()}>Confirm recovery of {data.recovery.eligibleCount}</Button></div>
        </DialogContent>
      </Dialog>
    </>
  );
}

type OctoberPushStatus = {
  id: string; title: string; scheduledAt: string; expiresAt: string; status: string;
  enabled: boolean; environment: string; lastError: string | null;
  counts: { pending: number; sending: number; attempting: number; sent: number; uncertain: number; suppressed: number };
};

function OctoberPushStatusCard() {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const queryClient = useQueryClient();
  const key = ["/api/push-campaigns/october-announcement"];
  const campaign = useQuery<OctoberPushStatus>({
    queryKey: key,
    queryFn: async () => (await apiRequest("GET", key[0])).json(),
    refetchInterval: 30000,
  });
  const cancel = useMutation({
    mutationFn: () => apiRequest("POST", `${key[0]}/cancel`),
    onSuccess: async () => {
      setConfirmCancel(false);
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  if (campaign.isLoading) return <Card><CardContent className="py-4 text-sm text-muted-foreground">Loading October push status…</CardContent></Card>;
  if (campaign.isError || !campaign.data) return <Card><CardContent className="space-y-2 py-4 text-sm"><p>October push status could not be loaded: {(campaign.error as Error)?.message}</p><Button variant="outline" size="sm" onClick={() => campaign.refetch()}>Try again</Button></CardContent></Card>;
  const data = campaign.data;
  const terminal = ["completed", "cancelled", "expired"].includes(data.status);
  const cancelDisabled = !data.enabled || terminal || cancel.isPending;
  const scheduled = new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(data.scheduledAt));
  return <>
    <Card><CardContent className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">October native push &amp; inbox announcement</h2><Badge variant={!data.enabled ? "secondary" : "outline"} className="capitalize">{data.status.replace(/_/g, " ")}</Badge></div>
      {!data.enabled && <p className="text-sm font-medium text-amber-700 dark:text-amber-400">Awaiting publish/enable — no push or inbox announcements will send.</p>}
      <p className="text-sm text-muted-foreground">Audience: members with registered iOS/Android devices and challenge announcements enabled. Web-only members are excluded.</p>
      <p className="text-sm"><span className="text-muted-foreground">Scheduled:</span> {scheduled} SAST</p>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground"><span>Pending {data.counts.pending}</span><span>Claimed {data.counts.sending}</span><span>Attempting {data.counts.attempting}</span><span>Provider accepted {data.counts.sent}</span><span>Needs review {data.counts.uncertain}</span><span>Suppressed {data.counts.suppressed}</span></div>
      {data.lastError && <p className="text-sm text-destructive">Latest campaign error: {data.lastError}</p>}
      {cancel.isError && <p role="alert" className="text-sm text-destructive">Campaign could not be cancelled: {(cancel.error as Error).message}</p>}
      <Button variant="outline" size="sm" disabled={cancelDisabled} onClick={() => setConfirmCancel(true)}>Cancel push campaign</Button>
    </CardContent></Card>
    <Dialog open={confirmCancel} onOpenChange={value => { if (!cancel.isPending) setConfirmCancel(value); }}><DialogContent className="gc-list-dialog"><DialogHeader><DialogTitle>Cancel October push campaign?</DialogTitle><DialogDescription>This permanently cancels pending deliveries. In-flight provider attempts cannot be recalled.</DialogDescription></DialogHeader><div className="flex justify-end gap-2"><Button variant="outline" disabled={cancel.isPending} onClick={() => setConfirmCancel(false)}>Keep campaign</Button><Button variant="destructive" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Confirm cancellation</Button></div></DialogContent></Dialog>
  </>;
}

export default function GlobalChallenges() {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const viewed = useRef<string | null>(null);
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const list = useGlobalChallenges();
  const action = useGlobalChallengeAction();
  const canUseOwnerView = !!list.data?.canManage || user?.isPlatformOwner === true;
  const { ownerView, setOwnerView } = useChallengeView(canUseOwnerView, list.data?.currentUserId ?? user?.id);
  const visibleChallenges = list.data?.challenges.filter(challenge => ownerView || challenge.status !== "draft") ?? [];
  useEffect(() => {
    if (!user?.id || !list.data || list.data.currentUserId !== user.id || list.isFetching || list.isError || viewed.current === user.id) return;
    viewed.current = user.id;
    trackEvent("global_challenge_viewed", {
      location: "challenge_list",
      role: canUseOwnerView ? "owner" : "participant",
      content: list.data.challenges.length ? "available" : "empty",
    });
  }, [list.data, list.isError, list.isFetching, user?.id, canUseOwnerView]);
  useEffect(() => {
    const futureCutoffs = list.data?.challenges.filter(challenge => challenge.status === "published")
      .map(challenge => challengeJoinCutoff(challenge).getTime()).filter(cutoff => cutoff > now);
    if (!futureCutoffs?.length) return;
    const remaining = Math.min(...futureCutoffs) - Date.now();
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, Math.min(remaining, 2_147_483_647)));
    return () => clearTimeout(timer);
  }, [list.data, now]);
  const create = (data: ChallengeInput) => {
    action.mutate({ method: "POST", path: "", data }, {
      onSuccess: (created) => {
        setOpen(false);
        toast({ title: "Draft saved" });
        if (created?.challenge?.id) navigate(`/global-challenges/${created.challenge.id}`);
      },
      onError: (error: Error) => toast({ title: "Could not save challenge", description: error.message, variant: "destructive" }),
    });
  };
  return (
    <div className="faya-intuitive faya-challenge-list">
      <div className="fi-container gc-list-container">
      <header className="fi-topbar gc-list-topbar">
        <Link href="/global-challenges" className="fi-brand" aria-label="FayaFlex challenges"><img className="fi-live-logo" src="/fayaflex-logo.webp" alt="" />FayaFlex</Link>
        <span className="fi-top-right">Community challenges</span>
      </header>
      {canUseOwnerView && <ChallengeViewToggle ownerView={ownerView} onChange={setOwnerView} disabled={action.isPending || open} />}
      <section className="fi-hero gc-list-hero" aria-labelledby="global-challenges-title">
        <div className="fi-hero-content">
          <p className="fi-eyebrow fi-status"><Globe2 size={14} aria-hidden="true" /> FayaFlex together</p>
          <h1 id="global-challenges-title">Global <em>challenges</em></h1>
          <p className="fi-hero-sub">Small teams. Daily activity. One shared leaderboard.</p>
        </div>
      </section>
      <div className="gc-list-body">
      {ownerView && !list.isError && list.data?.canManage && <div className="flex flex-wrap items-center justify-between gap-3"><Link href="/growth-review" className="text-sm font-semibold text-primary underline underline-offset-4">Growth review · 30 / 60 / 90-day plan</Link><Button onClick={() => setOpen(true)} size="sm" className="gc-list-create"><Plus className="h-4 w-4" /> Create</Button></div>}
      {ownerView && user?.isPlatformOwner === true && <TimelineAnnouncementCard key={`monday-${user.id}`} ownerId={user.id} monday />}
      {ownerView && list.data?.canManage && <><OctoberCampaignStatusCard /><OctoberPushStatusCard /></>}
      {ownerView && user?.isPlatformOwner === true && <PrizePushReminderCard key={`december-${user.id}`} ownerId={user.id} config={DECEMBER_JOIN_PUSH} />}
      {ownerView && user?.isPlatformOwner === true && <PrizePushReminderCard key={user.id} ownerId={user.id} />}
      {ownerView && user?.isPlatformOwner === true && <>
        <TimelineAnnouncementCard key={`summer-${user.id}`} ownerId={user.id} summer />
        <TimelineAnnouncementCard key={`winners-${user.id}`} ownerId={user.id} winners />
        <TimelineAnnouncementCard key={`timeline-${user.id}`} ownerId={user.id} />
      </>}
       {ownerView && user?.isPlatformOwner === true && <BoxingCorrectionCard key={`boxing-${user.id}`} ownerId={user.id} />}
      {list.isLoading ? <div className="gc-list-loading space-y-3" aria-busy="true"><p role="status" className="text-sm text-muted-foreground">Loading global challenges…</p><Skeleton className="h-36 w-full" /><Skeleton className="h-36 w-full" /></div>
        : list.isError ? <Card className="gc-list-state"><CardContent className="space-y-3 py-8 text-center"><p role="alert">Challenges could not be loaded.</p><p className="text-sm text-muted-foreground">Retry to see current registration windows and entry details.</p><Button variant="outline" disabled={list.isFetching} onClick={() => list.refetch()}>{list.isFetching ? "Retrying…" : "Try again"}</Button></CardContent></Card>
        : !visibleChallenges.length ? <Card className="gc-list-state border-dashed"><CardContent className="flex flex-col items-center gap-3 py-12 text-center"><span className="gc-list-state-icon"><Trophy className="h-9 w-9 text-primary" /></span><p className="font-semibold">No global challenges yet</p><p className="max-w-sm text-sm text-muted-foreground">When a challenge opens, you'll find the dates, prizes and entry details here.</p>{ownerView && list.data?.canManage && <Button variant="outline" onClick={() => setOpen(true)}>Create a draft</Button>}</CardContent></Card>
        : <div className="gc-list-cards">{visibleChallenges.map(challenge => (
          <Card key={challenge.id} className="gc-list-card">
            <Link state={{ challengeSource: "list" }} href={`/global-challenges/${encodeURIComponent(challenge.id)}`} className="gc-list-link">
              <CardContent className="gc-list-card-content">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="mb-3 flex flex-wrap items-center gap-2"><Badge variant="secondary" className="gc-list-phase capitalize">{challenge.phase}</Badge><span className="text-xs text-muted-foreground">Africa/Johannesburg</span></div><h2 className="font-bold">{challenge.title}</h2><p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{challenge.description || "Compete together across the challenge window."}</p></div><ChevronRight className="gc-list-arrow mt-2 h-5 w-5 shrink-0" /></div>
                <div className="gc-list-meta"><span className="flex items-center gap-1 text-muted-foreground"><CalendarDays className="h-4 w-4 shrink-0" />{formatChallengeDate(challenge.startDate)} – {formatChallengeDate(challenge.endDate)}</span><span>Team {formatRand(challenge.teamPrizeCents)}</span><span>Individual {formatRand(challenge.individualPrizeCents)}</span><span className="text-muted-foreground">Entry closes {formatChallengeDate(challengeJoinCutoffDate(challenge))} at 00:00 SAST</span></div>
                <p className="gc-list-entry">{challenge.status === "published" && now < challengeJoinCutoff(challenge).getTime() ? "Registration open · View details and enter" : challenge.status === "draft" ? "Draft · Review before publishing" : challenge.status === "cancelled" ? "Cancelled · View challenge details" : challenge.status === "finalized" ? "Entry closed · View final results" : "Entry closed · View standings and your entry"}</p>
              </CardContent>
            </Link>
            {(challenge.status === "published" || challenge.status === "finalized") && (
              <div className="flex border-t divide-x">
              {challenge.status === "published" && now < challengeJoinCutoff(challenge).getTime() && (
                <Link state={{ challengeSource: "list" }} href={`/global-challenges/${encodeURIComponent(challenge.id)}#join`}
                  className="flex flex-1 min-h-11 items-center justify-center text-sm font-semibold text-primary hover:underline">Join / view entry</Link>
              )}
              <Link state={{ challengeSource: "list" }} href={`/global-challenges/${encodeURIComponent(challenge.id)}#standings`}
                className="flex flex-1 min-h-11 items-center justify-center gap-2 text-sm font-semibold text-primary hover:underline"
                aria-label={`Leaderboard: ${challenge.title}`}>
                <Trophy size={16} aria-hidden="true" />Leaderboard
              </Link>
              </div>
            )}
          </Card>
        ))}</div>}
      </div>
      {list.data?.currentUserId && <footer className="gc-list-account text-center text-xs text-muted-foreground">Account ID: <span className="select-all font-mono">{list.data.currentUserId}</span></footer>}
      <Dialog open={open} onOpenChange={value => { if (!action.isPending) setOpen(value); }}>
        <DialogContent className="gc-list-dialog max-h-[85dvh] overflow-y-auto"><DialogHeader><DialogTitle>Create global challenge</DialogTitle><DialogDescription>Set the dates and owner-funded prizes. You can review the draft before publishing.</DialogDescription></DialogHeader><GlobalChallengeForm pending={action.isPending} onSubmit={create} onCancel={() => setOpen(false)} /></DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
