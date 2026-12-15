import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiRequest } from "@/lib/queryClient";

const count = z.number().int().nonnegative();
const campaignSchema = z.object({
  campaignId: z.string().min(1),
  title: z.string(),
  body: z.string(),
  eligibleUsers: count,
  eligibleDevices: count,
  status: z.string().min(1),
  counts: z.object({
    pending: count,
    attempting: count,
    sent: count,
    failed: count,
    skipped: count,
    uncertain: count,
  }),
  canSend: z.boolean(),
  canResumePending: z.boolean(),
  approvalExpiresAt: z.string().datetime({ offset: true }).nullable(),
  blockedReason: z.string().nullable(),
});
type Campaign = z.infer<typeof campaignSchema>;

function errorMessage(error: unknown): string {
  if (!(error instanceof Error) || !error.message) return "The request could not be confirmed.";
  const text = error.message.replace(/^\d{3}:\s*/, "");
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === "object" && "message" in body && typeof body.message === "string") {
      return body.message;
    }
    return "The server rejected the request.";
  } catch {
    return text;
  }
}

export interface PushCampaignConfig {
  endpoint: string; confirmation: string; storageKey: string;
  heading: string; sendLabel: string; confirmTitle: string; statusName: string;
}
export const PRIZE_REMINDER_PUSH: PushCampaignConfig = {
  endpoint: "/api/push-campaigns/prize-reminder", confirmation: "SEND_PRIZE_REMINDER", storageKey: "fayaflex_prize_push_requested",
  heading: "Prize phone push reminder", sendLabel: "Send prize reminder", confirmTitle: "Send prize phone reminder once?", statusName: "Prize push",
};
export const DECEMBER_JOIN_PUSH: PushCampaignConfig = {
  endpoint: "/api/push-campaigns/december-join", confirmation: "SEND_DECEMBER_JOIN_INVITE", storageKey: "fayaflex_december_join_push_requested",
  heading: "Summer Challenge phone invitation", sendLabel: "Send Summer Challenge invitation", confirmTitle: "Send the Summer Challenge invitation once?", statusName: "Invitation push",
};

async function requestCampaign(config: PushCampaignConfig, method: "GET" | "POST"): Promise<Campaign> {
  const { endpoint } = config;
  const response = await apiRequest(method, method === "POST" ? `${endpoint}/send` : endpoint,
    method === "POST" ? { confirmation: config.confirmation } : undefined);
  const parsed = campaignSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error("The server returned an invalid push campaign status. Refresh status before taking any action.");
  return parsed.data;
}

// Only mounted for an authenticated platform owner. The server independently authorizes every request.
export default function PrizePushReminderCard({ ownerId, config = PRIZE_REMINDER_PUSH }: { ownerId: string; config?: PushCampaignConfig }) {
  const { endpoint } = config;
  const [confirmation, setConfirmation] = useState<"initial" | "resume" | null>(null);
  const [verifiedStatus, setVerifiedStatus] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const native = Capacitor.isNativePlatform();
  const storageKey = `${config.storageKey}_${ownerId}`;
  const [requestedCampaign, setRequestedCampaign] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const requestedRef = useRef(requestedCampaign);
  const inFlightRef = useRef(false);
  const generationRef = useRef(0);
  const queryClient = useQueryClient();
  const key = [endpoint, ownerId];
  const campaign = useQuery({
    queryKey: key,
    queryFn: async () => {
      const generation = generationRef.current;
      const beganDuringSend = inFlightRef.current;
      const result = await requestCampaign(config, "GET");
      // Only a GET started outside a mutation and completed in the same generation is authoritative.
      // A late response from before the POST must never unlock another submission.
      if (!beganDuringSend && !inFlightRef.current && generation === generationRef.current) {
        setVerifiedStatus(JSON.stringify(result));
        if (result.canSend && result.status === "ready" && result.approvalExpiresAt === null &&
          !result.blockedReason && Object.values(result.counts).every(value => value === 0)) {
          requestedRef.current = null;
          setRequestedCampaign(null);
          try { sessionStorage.removeItem(storageKey); } catch { /* In-memory authorization remains authoritative. */ }
        }
      }
      return result;
    },
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchInterval: 15000,
  });
  const send = useMutation({
    mutationFn: (_action: "initial" | "resume") => requestCampaign(config, "POST"),
    retry: false,
    onSuccess: data => {
      queryClient.setQueryData(key, data);
      setConfirmation(null);
    },
    onError: () => setConfirmation(null),
    onSettled: () => {
      inFlightRef.current = false;
      generationRef.current++;
    },
  });
  const data = campaign.data;
  const approvalExpiresAt = data?.approvalExpiresAt;
  useEffect(() => {
    setNow(Date.now());
    if (!approvalExpiresAt) return;
    const remaining = new Date(approvalExpiresAt).getTime() - Date.now();
    if (remaining <= 0) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(remaining + 1, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [approvalExpiresAt]);
  const alreadyRequested = !!data && requestedCampaign === data.campaignId;
  const hasOutcomes = !!data && Object.values(data.counts).some(value => value > 0);
  const approvalExpired = data?.status === "expired" || !!approvalExpiresAt && new Date(approvalExpiresAt).getTime() <= now;
  const available = !!data && verifiedStatus === JSON.stringify(data) && !native &&
    !campaign.isError && !campaign.isFetching && !send.isPending && !data.blockedReason;
  const canSend = available && !!data?.canSend && data.status === "ready" && data.approvalExpiresAt === null &&
    !hasOutcomes && !alreadyRequested;
  const canResume = available && !!data?.canResumePending && !!approvalExpiresAt && !approvalExpired &&
    ["sending", "needs_review", "pending_confirmation"].includes(data.status) && data.counts.pending > 0 && data.counts.attempting === 0;

  const confirm = () => {
    if (!data || !confirmation || inFlightRef.current || !(confirmation === "initial" ? canSend : canResume)) return;
    if (confirmation === "initial" && requestedRef.current === data.campaignId) return;
    if (confirmation === "resume" && (!approvalExpiresAt || new Date(approvalExpiresAt).getTime() <= Date.now())) return;
    // The latch prevents concurrent/ambiguous retries, not permanent authorization.
    // Only a fresh authoritative GET can permit a new approval or a pending-only resume.
    inFlightRef.current = true;
    generationRef.current++;
    setVerifiedStatus(null);
    requestedRef.current = data.campaignId;
    setRequestedCampaign(data.campaignId);
    try {
      sessionStorage.setItem(storageKey, data.campaignId);
    } catch {
      // The in-memory latch still prevents a duplicate when session storage is unavailable.
    }
    send.mutate(confirmation);
  };

  return (
    <section aria-label={config.heading}>
      <Card>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{config.heading}</h2>
            {data && <Badge variant="outline" className="capitalize">{data.status.replace(/_/g, " ")}</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">Owner-only, one-time phone notification. Nothing sends until you explicitly confirm.</p>
          {native && <p className="text-sm text-amber-700 dark:text-amber-400">Sending and resuming are available only on the <a className="underline" href="https://fayaflex.com/global-challenges">FayaFlex website</a>. Open the website and sign in as the platform owner.</p>}
          {campaign.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading {config.statusName.toLowerCase()} status…</p>}
          {campaign.isError && <div role="alert" className="space-y-1 text-sm text-destructive">
            <p>{config.statusName} status could not be loaded.</p>
            <p className="break-words">{errorMessage(campaign.error)}</p>
          </div>}
          {data && <>
            <div className="space-y-2 rounded-md border bg-muted/30 p-3">
              <p className="whitespace-pre-wrap break-words font-semibold">{data.title}</p>
              <p className="whitespace-pre-wrap break-words text-sm">{data.body}</p>
            </div>
            <p className="text-sm">Audience: {data.eligibleUsers} users · {data.eligibleDevices} registered phone devices</p>
            <p className="text-xs text-muted-foreground">Registered devices do not guarantee notification permission or delivery. Provider submission does not mean the notification was delivered, displayed or read.</p>
            <p className="text-xs text-muted-foreground">Status counts are users, not device submission totals.</p>
            <div className="space-y-1 text-xs text-muted-foreground" aria-label="Push user outcome counts">
              <p>Users never attempted {data.counts.pending}</p>
              <p>Users currently being attempted {data.counts.attempting}</p>
              <p>Users with all active devices accepted {data.counts.sent}</p>
              <p>Users with at least one rejected device {data.counts.failed} (other devices may have been accepted)</p>
              <p>Users skipped {data.counts.skipped}</p>
              <p>Users with unknown device outcomes {data.counts.uncertain}</p>
            </div>
            {approvalExpiresAt && <p className="text-xs text-muted-foreground">Approval expires: <time dateTime={approvalExpiresAt}>{new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Johannesburg" }).format(new Date(approvalExpiresAt))} SAST</time></p>}
            {data.blockedReason && <p role="alert" className="break-words text-sm text-amber-700 dark:text-amber-400">Sending blocked: {data.blockedReason}{data.blockedReason === "production_only" ? " — Sending is available only on the production website." : ""}</p>}
            {approvalExpired && <p className="text-sm text-amber-700 dark:text-amber-400">Approval expired. Never-attempted recipients cannot be resumed. Attempted or unknown outcomes will not be retried.</p>}
            {(data.counts.uncertain > 0 || ["unknown", "uncertain", "needs_review"].includes(data.status.toLowerCase())) &&
              <p className="text-sm text-amber-700 dark:text-amber-400">Some outcomes need review. Notifications may already have been submitted; unknown or attempted recipients must not be resent.</p>}
          </>}
          {send.isSuccess && <p role="status" className="text-sm">{send.variables === "resume" ? "Resume" : "Send"} request accepted. Check user outcome counts above; phone delivery is not confirmed.</p>}
          {send.isError && <div role="alert" className="space-y-1 text-sm text-destructive">
            <p className="break-words">{errorMessage(send.error)}</p>
            <p>{canSend ? "Fresh status confirms no campaign approval exists. You may explicitly confirm a new send." : "Send outcome could not be confirmed. Do not resend. Refresh status to check this campaign."}</p>
          </div>}
          {alreadyRequested && !send.isPending && !send.isError && !send.isSuccess &&
            <p className="text-sm text-muted-foreground">A send request was already made in this session. Only authoritative status can permit a new approval or a never-attempted-only resume.</p>}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={!canSend} onClick={() => setConfirmation("initial")}>{send.isPending && send.variables === "initial" ? "Starting send…" : config.sendLabel}</Button>
            {data && !data.canSend && <Button variant="outline" size="sm" disabled={!canResume} onClick={() => setConfirmation("resume")}>Resume never-attempted recipients</Button>}
            <Button variant="outline" size="sm" disabled={campaign.isFetching || send.isPending} onClick={() => campaign.refetch()}>
              {campaign.isFetching ? "Refreshing push status…" : "Refresh push status"}
            </Button>
          </div>
        </CardContent>
      </Card>
      <Dialog open={confirmation !== null} onOpenChange={value => { if (!value && !send.isPending) setConfirmation(null); }}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{confirmation === "resume" ? "Resume never-attempted recipients?" : config.confirmTitle}</DialogTitle>
            <DialogDescription>{confirmation === "resume"
              ? `Explicitly resume only ${data?.counts.pending} users whose recipients have never been attempted, within the existing approval window. Unknown, attempting, accepted, rejected and skipped rows are not retried. This does not create a new audience or extend approval.`
              : `This explicitly starts a one-time push campaign for ${data?.eligibleUsers} users with ${data?.eligibleDevices} registered phone devices. It cannot be recalled. Permission and phone delivery are not guaranteed, and unknown outcomes must not be resent.`}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2 rounded-md border p-3">
            <p className="whitespace-pre-wrap break-words font-semibold">{data?.title}</p>
            <p className="whitespace-pre-wrap break-words text-sm">{data?.body}</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" disabled={send.isPending} onClick={() => setConfirmation(null)}>Cancel</Button>
            <Button disabled={confirmation === "resume" ? !canResume : !canSend} onClick={confirm}>{send.isPending ? "Starting send…" : confirmation === "resume" ? "Confirm resume never-attempted" : "Confirm send once"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}