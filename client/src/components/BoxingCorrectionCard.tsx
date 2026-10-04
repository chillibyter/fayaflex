import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

type Correction = {
  status: "ready" | "applied" | "unavailable";
  date: "2026-10-04";
  calories: 199;
  source: "apple_health";
  before?: number;
  after?: number;
  postId?: string;
  message?: string;
};

const path = "/api/activity-corrections/boxing-199";

function validateCorrection(value: unknown): Correction {
  if (!value || typeof value !== "object") throw new Error("No correction status was returned.");
  const result = value as Correction;
  if (!["ready", "applied", "unavailable"].includes(result.status) ||
    result.date !== "2026-10-04" || result.calories !== 199 || result.source !== "apple_health" ||
    (result.message !== undefined && typeof result.message !== "string") ||
    (result.postId !== undefined && typeof result.postId !== "string") ||
    [result.before, result.after].some(total => total !== undefined && (typeof total !== "number" || !Number.isFinite(total) || total < 0))) {
    throw new Error("The correction details could not be verified. Refresh correction status.");
  }
  if (result.status === "ready" &&
    (result.before === undefined || result.after === undefined || !result.postId?.trim() ||
      Math.abs(result.before - result.after - 199) > 0.000001)) {
    throw new Error("The source-day totals or workout reference are missing or inconsistent. Refresh correction status before confirming.");
  }
  return result;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request could not be completed.";
}

export default function BoxingCorrectionCard({ ownerId }: { ownerId: string }) {
  const [confirm, setConfirm] = useState(false);
  const [applied, setApplied] = useState<Correction | null>(null);
  const lock = useRef(false);
  const refreshLock = useRef(false);
  const invalidated = useRef(false);
  const qc = useQueryClient();
  const key = [path, ownerId];
  const preview = useQuery<Correction>({
    queryKey: key,
    queryFn: async () => validateCorrection(await (await apiRequest("GET", path)).json()),
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  // Invalidate all other cached views, including totals, feeds and challenge standings.
  // Keep this status intact so an applied confirmation cannot disappear during refetches.
  const recordApplied = (result: Correction) => {
    setApplied(result);
    qc.setQueryData(key, result);
    setConfirm(false);
    if (!invalidated.current) {
      invalidated.current = true;
      void qc.invalidateQueries({ predicate: query => query.queryKey[0] !== path });
    }
  };
  const recordAppliedRef = useRef(recordApplied);
  recordAppliedRef.current = recordApplied;
  useEffect(() => {
    if (preview.data?.status === "applied" && !invalidated.current) {
      recordAppliedRef.current(preview.data);
    }
  }, [preview.data]);

  const correction = useMutation({
    mutationFn: async (postId: string) => {
      const result = validateCorrection(await (await apiRequest("POST", path, {
        confirmation: "REMOVE_BOXING_199_AND_POST",
        postId,
      })).json());
      if (result.status !== "applied") {
        throw new Error(result.message || "The server did not confirm that the correction was applied.");
      }
      return result;
    },
    onSuccess: recordApplied,
    onSettled: () => { lock.current = false; },
    retry: false,
  });
  const data = applied ?? preview.data;
  const canApply = data?.status === "ready" && !applied && !preview.isError &&
    !preview.isFetching && !correction.isPending && !correction.isError;

  const refreshStatus = async () => {
    if (lock.current || refreshLock.current) return;
    refreshLock.current = true;
    try {
      const result = await preview.refetch();
      if (result.isSuccess && result.data) {
        if (result.data.status === "applied") recordAppliedRef.current(result.data);
        // Only a successful status check clears an uncertain POST outcome.
        correction.reset();
        setConfirm(false);
      }
    } finally {
      refreshLock.current = false;
    }
  };

  return <Card data-testid="boxing-correction"><CardContent className="space-y-3 p-5">
    <h2 className="font-semibold">Correct your 199-calorie boxing workout</h2>
    <p className="text-sm">4 October 2026 (2026-10-04) · Apple Health · Deduction: 199 calories</p>
    <p className="text-sm text-muted-foreground">This corrects your own workout in FayaFlex only. It permanently excludes this 199-calorie boxing workout from the Apple Health source day in FayaFlex, including future syncs. No source Health data will be edited. Steps and distance remain unchanged.</p>
    {preview.isLoading && !applied && <div className="space-y-2" aria-busy="true"><p role="status" className="text-sm text-muted-foreground">Loading correction status…</p><Skeleton className="h-12 w-full" /></div>}
    {data && <div className="space-y-1 text-sm">
      <p className="font-medium">Apple Health source daily calorie total for 4 October 2026</p>
      <p>Before: {data.before !== undefined ? `${data.before.toLocaleString()} calories` : "Not provided"} · After: {data.after !== undefined ? `${data.after.toLocaleString()} calories` : "Not provided"}</p>
      <p className="text-muted-foreground">These are source daily totals, not your combined cross-provider total.</p>
    </div>}
    {data?.status === "applied" && <div role="status" className="space-y-1 text-sm font-medium">
      <p>Correction applied. The permanent FayaFlex-only Apple Health source-day exclusion is in place. This correction cannot be applied again.</p>
      {data.message && <p className="whitespace-pre-wrap">{data.message}</p>}
    </div>}
    {data?.status === "unavailable" && <p role="status" className="text-sm">{data.message || "This workout is not available for correction on your account. Refresh status to check again."}</p>}
    {preview.isError && <p role="alert" className="text-sm text-destructive">Could not verify the current correction status. {errorMessage(preview.error)} Use Refresh correction status. If access has expired, sign in again.</p>}
    {correction.isPending && <p role="status" className="text-sm">Deducting 199 calories and deleting the boxing post… Waiting for confirmation. Please keep this screen open.</p>}
    {correction.isError && <p role="alert" className="text-sm text-destructive">The result is not confirmed and may already have been applied. {errorMessage(correction.error)} Refresh correction status before taking any further action. Do not resubmit while the outcome is uncertain.</p>}
    <div className="flex flex-wrap gap-2">
      <Button disabled={!canApply} onClick={() => { if (canApply && !lock.current && !refreshLock.current) setConfirm(true); }}>
        {data?.status === "applied" ? "Correction applied" : "Review correction"}
      </Button>
      <Button variant="outline" disabled={correction.isPending || preview.isFetching} onClick={() => { void refreshStatus(); }}>
        {preview.isFetching ? "Refreshing…" : "Refresh correction status"}
      </Button>
    </div>
    <Dialog open={confirm} onOpenChange={value => { if (!lock.current && !correction.isPending) setConfirm(value); }}>
      <DialogContent className="gc-list-dialog max-h-[85dvh] overflow-y-auto">
        <DialogHeader>
           <DialogTitle>Remove 199 calories and the boxing post?</DialogTitle>
           <DialogDescription>Confirm correction of your own Apple Health boxing workout on 4 October 2026. This deducts 199 calories from that day's source total and deletes the boxing timeline post, including its likes and comments. No new post or notification will be sent.</DialogDescription>
        </DialogHeader>
        {data && <p className="text-sm">Apple Health source daily total: {data.before?.toLocaleString()} → {data.after?.toLocaleString()} calories. This is not the combined cross-provider total.</p>}
        <p className="text-sm text-muted-foreground">The FayaFlex-only source-day exclusion for this workout is permanent and prevents future syncs from restoring these calories. No source Health data will be edited. Steps and distance remain unchanged.</p>
        {correction.isPending && <p role="status" className="text-sm">Applying correction… Waiting for confirmation.</p>}
        {correction.isError && <p role="alert" className="text-sm text-destructive">The result is uncertain. {errorMessage(correction.error)} Close this dialog and refresh correction status; do not retry the correction.</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={correction.isPending} onClick={() => { if (!lock.current) setConfirm(false); }}>Not now</Button>
          <Button variant="destructive" disabled={!canApply} onClick={() => {
            if (lock.current || refreshLock.current || !canApply || !data?.postId) return;
            lock.current = true;
            correction.mutate(data.postId);
           }}>{correction.isPending ? "Applying…" : "Remove 199 calories and boxing post"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  </CardContent></Card>;
}