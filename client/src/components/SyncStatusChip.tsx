import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { z } from "zod";
import { PulseChip } from "@/components/ui/pulse-chip";
import { apiRequest } from "@/lib/queryClient";
import { subscribeSyncStatus, getSyncStatus, syncStatusView } from "@/lib/sync-status";

// Strip unrelated fields, including lastSyncAt: connecting a source may set
// that timestamp without a confirmed health read. Reject malformed rows.
const connectionsSchema = z.array(z.object({
  provider: z.enum(["apple_health", "android_health", "huawei_health", "garmin_connect"]),
  isConnected: z.boolean(),
}));

export interface SyncStatusChipProps {
  currentUserId: string;
}

/** Read-only, session-observed status. Opening this link never starts a sync. */
export default function SyncStatusChip({ currentUserId }: SyncStatusChipProps) {
  return currentUserId ? <AccountSyncStatusChip key={currentUserId} currentUserId={currentUserId} /> : null;
}

function AccountSyncStatusChip({ currentUserId }: SyncStatusChipProps) {
  const descriptionId = useId();
  const mounted = useRef(true);
  const [tickTime, setTickTime] = useState(Date.now);
  // Store updates also render between timer ticks; include their current time.
  const now = Math.max(tickTime, Date.now());
  const readSnapshot = useCallback(() => getSyncStatus(currentUserId), [currentUserId]);
  const snapshot = useSyncExternalStore(subscribeSyncStatus, readSnapshot, readSnapshot);

  useEffect(() => {
    mounted.current = true;
    const timer = window.setInterval(() => setTickTime(Date.now()), 30_000);
    return () => {
      mounted.current = false;
      window.clearInterval(timer);
    };
  }, []);

  const devices = useQuery({
    queryKey: ["/api/devices", "sync-status", currentUserId],
    queryFn: async () => {
      const response = await apiRequest("GET", "/api/devices");
      const connections = connectionsSchema.parse(await response.json());
      if (!mounted.current) throw new Error("Sync status account changed");
      return connections;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

  const view = devices.isError || devices.isPaused ? {
    label: "Sync status unavailable",
    variant: "outline" as const,
    detail: "Connected sources could not be checked. Open connected sources to review status or retry. No successful sync is confirmed by this check.",
  } : devices.isPending || devices.isFetching ? {
    label: "Checking sync status...",
    variant: "outline" as const,
    detail: "Checking which health sources are connected. This check does not start a sync.",
  } : syncStatusView(devices.data, snapshot, now);

  return (
    <div className="min-w-0" data-testid="sync-status-chip">
      <Link
        href="/track?tab=devices"
        className="inline-flex max-w-full items-center focus-visible:outline"
        style={{
          minHeight: "var(--pulse-button-height-sm)",
          minWidth: "var(--pulse-button-height-sm)",
          paddingInline: "var(--space-1)",
          borderRadius: "var(--radius-full)",
          outlineColor: "var(--focus-ring)",
          outlineWidth: "var(--pulse-button-focus-width)",
          outlineOffset: "var(--pulse-button-focus-offset)",
        }}
        aria-describedby={descriptionId}
        aria-label={view.label}
        title={`${view.label} — ${view.detail}`}
        data-testid="link-sync-status"
      >
        <span role="status" aria-live="polite" aria-atomic="true">
          <PulseChip variant={view.variant}>{view.label}</PulseChip>
        </span>
      </Link>
      <span id={descriptionId} className="sr-only">{view.detail}</span>
    </div>
  );
}
