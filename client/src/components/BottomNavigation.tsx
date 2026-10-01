import { useLocation, Link } from "wouter";
import { useEffect, useRef, useState } from "react";
import { Home, User, Trophy, Users, Plus, RefreshCw, Loader2 } from "lucide-react";
import { Capacitor } from "@capacitor/core";
import { useQuery } from "@tanstack/react-query";
import LogActivityDialog from "@/components/LogActivityDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { healthService } from "@/lib/healthService";
import { trackEvent } from "@/lib/analytics";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { healthFailureReason, HealthJourneyError, readHealthSyncOutcome, trackHealthSyncOutcome } from "@/lib/health-journey";
import type { HealthFailureReason, HealthProvider } from "@/lib/health-journey";

const leftItems = [
  { path: "/", label: "Home", icon: Home },
  { path: "/leaderboard", label: "Leaderboard", icon: Trophy },
];

const rightItems = [
  { path: "/teams", label: "Teams", icon: Users },
  { path: "/profile", label: "Profile", icon: User },
];

type DeviceConnection = {
  provider: "apple_health" | "android_health" | "huawei_health" | "garmin_connect";
  isConnected: boolean;
};

export default function BottomNavigation() {
  const [location, navigate] = useLocation();
  const { user } = useAuth();
  const { toast } = useToast();

  const [logOpen, setLogOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [emptyPromptOpen, setEmptyPromptOpen] = useState(false);
  const [syncPrompt, setSyncPrompt] = useState<"no_new_data" | "failed" | "partial_sync">("no_new_data");
  const syncInFlight = useRef(false);

  // Garmin's OAuth callback redirects to "/", so this mounted navigation
  // receives the success marker even when the device card is not visible.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.has("garmin_error")) {
      url.searchParams.delete("garmin_error");
      window.history.replaceState({}, "", url.toString());
      trackEvent("health_connect_failed", { provider: "garmin_connect", location: "oauth_callback", reason: "authorization_failed" });
      toast({ title: "Garmin connection failed", description: "Try connecting again from Track Activity, or log your activity manually.", variant: "destructive" });
      return;
    }
    if (url.searchParams.get("garmin_connected") !== "1") return;
    url.searchParams.delete("garmin_connected");
    window.history.replaceState({}, "", url.toString());
    trackEvent("health_connected", { provider: "garmin_connect", location: "oauth_callback" });
    toast({ title: "Garmin Connected!", description: "Your Garmin account is connected. Open Track Activity to check sync status or sync again." });
    queryClient.invalidateQueries({ queryKey: ["/api/devices"] });
    queryClient.invalidateQueries({ queryKey: ["/api/activities"] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
    queryClient.invalidateQueries({ queryKey: ["/api/goals/suggested"] });
  }, []);

  // We only consider the FAB "sync mode" on native platforms where the
  // health-service is actually wired up. On the web build (and inside the
  // Replit preview) the FAB always opens the manual log dialog.
  const isNative = Capacitor.isNativePlatform();

  const { data: devices = [] } = useQuery<DeviceConnection[]>({
    queryKey: ["/api/devices"],
    enabled: !!user,
  });

  const nativeHealthConnected = devices.some(
    (d) => d.isConnected && d.provider !== "garmin_connect"
  );
  const garminConnected = devices.some(
    (d) => d.isConnected && d.provider === "garmin_connect"
  );
  const syncMode = isNative && (nativeHealthConnected || garminConnected);

  const isActive = (path: string) => {
    if (path === "/") return location === "/";
    return location.startsWith(path);
  };

  const invalidateTodayQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/devices"] });
    queryClient.invalidateQueries({ queryKey: ["/api/activities"] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard/stats"] });
    queryClient.invalidateQueries({ queryKey: ["/api/progress/chart"] });
    queryClient.invalidateQueries({ queryKey: ["/api/feed"] });
    queryClient.invalidateQueries({ queryKey: ["/api/stakes/active"] });
  };

  const runDeviceSync = async () => {
    if (syncInFlight.current) return;
    syncInFlight.current = true;
    setSyncing(true);
    let foundData = false;
    let syncedNative = false;
    let syncedGarmin = false;
    const failures: { provider: HealthProvider; reason: HealthFailureReason }[] = [];
    const attemptProvider: HealthProvider = nativeHealthConnected && garminConnected ? "multiple" : garminConnected ? "garmin_connect" : "native_health";
    trackEvent("health_sync_started", { provider: attemptProvider, location: "bottom_navigation" });
    try {
      // Native health (Apple / Android / Huawei): pull today's data via the
      // health-service and POST to the same /api/devices/sync endpoint used
      // by the open-app auto-sync hook.
      if (nativeHealthConnected) {
        let provider: HealthProvider = "native_health";
        let stage: HealthFailureReason = "read_failed";
        try {
          provider = await healthService.getProviderName();
          const available = await healthService.isAvailable();
          if (!available) throw new HealthJourneyError("service_unavailable", "Health service unavailable.");
          if (provider === "android_health" && !(await healthService.checkPermissions())) {
            trackEvent("health_permission_attention", { provider, location: "bottom_navigation", reason: "check_not_granted" });
            throw new HealthJourneyError("permission_unavailable", "Review Health Connect permissions.");
          }
          const endDate = new Date();
          const startDate = new Date();
          startDate.setHours(0, 0, 0, 0);

          const [healthData, detailedWorkouts] = await Promise.all([
            healthService.getHealthData(startDate, endDate, (user as any)?.bmr),
            healthService.getDetailedWorkouts(1).catch(() => [] as any[]),
          ]);

          if (healthData.length > 0 || detailedWorkouts.length > 0) {
            stage = "upload_failed";
            const res = await apiRequest("POST", "/api/devices/sync", {
              provider,
              activities: healthData,
              workouts: detailedWorkouts,
            });
            if (await readHealthSyncOutcome(res) === "data_synced") {
              foundData = true;
              syncedNative = true;
            }
          }
        } catch (error) {
          failures.push({ provider, reason: error instanceof HealthJourneyError ? healthFailureReason(error) : stage });
        }
      }

      // Garmin: server-side fetch for the past day.
      if (garminConnected) {
        try {
          const res = await apiRequest("POST", "/api/garmin/sync", { days: 1 });
          if (await readHealthSyncOutcome(res) === "data_synced") {
            foundData = true;
            syncedGarmin = true;
          }
        } catch (error) {
          failures.push({ provider: "garmin_connect", reason: error instanceof HealthJourneyError ? healthFailureReason(error) : "upload_failed" });
        }
      }

      invalidateTodayQueries();

      if (foundData) {
        trackHealthSyncOutcome(syncedNative && syncedGarmin ? "multiple" : syncedGarmin ? "garmin_connect" : "native_health", "bottom_navigation", "data_synced");
        if (failures.length === 0) {
          toast({ title: "Synced", description: "Latest activity pulled from your device." });
        }
      }
      if (failures.length > 0) {
        for (const failure of failures) {
          trackEvent("health_sync_failed", { ...failure, location: "bottom_navigation", outcome: foundData ? "partial_sync" : "failed" });
        }
        setSyncPrompt(foundData ? "partial_sync" : "failed");
        setEmptyPromptOpen(true);
      } else if (!foundData) {
        trackHealthSyncOutcome(attemptProvider, "bottom_navigation", "no_new_data");
        // Nothing came back from the device — give the user a manual escape hatch.
        setSyncPrompt("no_new_data");
        setEmptyPromptOpen(true);
      }
    } finally {
      syncInFlight.current = false;
      setSyncing(false);
    }
  };

  const handleFabClick = () => {
    if (syncing) return;
    if (syncMode) {
      // User has at least one health source connected — keep the existing
      // one-tap sync behavior.
      runDeviceSync();
    } else if (isNative) {
      // Native build but nothing connected yet — go to the Track Activity
      // page (same page as Profile → "Log activity"), where the user can
      // connect a health source or log manually.
      navigate("/track");
    } else {
      // Web build — no native health to connect to, go straight to manual.
      setLogOpen(true);
    }
  };

  const FabIcon = syncing ? Loader2 : syncMode ? RefreshCw : Plus;

  return (
    <>
      <nav
        className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t border-border"
        style={{
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
          WebkitTapHighlightColor: "transparent",
        }}
      >
        <div className="relative flex items-center justify-around h-16 max-w-screen-lg mx-auto">
          {leftItems.map((item) => {
            const active = isActive(item.path);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                className={`flex flex-col items-center justify-center gap-1 px-3 py-2 min-w-[64px] transition-colors cursor-pointer select-none ${
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground active:text-foreground"
                }`}
                style={{ WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <Icon className={`h-6 w-6 ${active ? "stroke-[2.5px]" : ""}`} />
                <span className={`text-xs ${active ? "font-semibold" : "font-medium"}`}>{item.label}</span>
              </Link>
            );
          })}

          {/* Center FAB — syncs from device when one is connected; when nothing
              is connected it goes to the Track Activity page on native, or
              opens the manual log dialog on web. */}
          <div className="flex flex-col items-center justify-center min-w-[72px]">
            <button
              type="button"
              onClick={handleFabClick}
              aria-label={syncMode ? "Sync from device" : "Log activity"}
              data-testid="button-log-activity"
              disabled={syncing}
              className="-mt-6 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active-elevate-2 disabled:opacity-80"
              style={{ WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}
            >
              <FabIcon className={`h-7 w-7 stroke-[2.5px] ${syncing ? "animate-spin" : ""}`} />
            </button>
            <span className="text-[10px] text-muted-foreground font-medium mt-0.5">
              {syncing ? "Syncing" : syncMode ? "Sync" : "Log"}
            </span>
          </div>

          {rightItems.map((item) => {
            const active = isActive(item.path);
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                className={`flex flex-col items-center justify-center gap-1 px-3 py-2 min-w-[64px] transition-colors cursor-pointer select-none ${
                  active ? "text-primary" : "text-muted-foreground hover:text-foreground active:text-foreground"
                }`}
                style={{ WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}
                data-testid={`nav-${item.label.toLowerCase()}`}
              >
                <Icon className={`h-6 w-6 ${active ? "stroke-[2.5px]" : ""}`} />
                <span className={`text-xs ${active ? "font-semibold" : "font-medium"}`}>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <LogActivityDialog open={logOpen} onOpenChange={setLogOpen} />

      <AlertDialog open={emptyPromptOpen} onOpenChange={setEmptyPromptOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {syncPrompt === "partial_sync" ? "Some sources could not sync" : syncPrompt === "failed" ? "Sync could not be completed" : "No new activity data"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {syncPrompt === "no_new_data"
                ? "No new activity was returned for today. It may already be synced, or your health app may not have shared it yet. Check permissions and sync your device with its health app, then retry."
                : syncPrompt === "partial_sync"
                  ? "Activity from one source was synced, but another source failed. This is not an empty-data result. Check your connection and health permissions, then retry."
                  : "We could not confirm a sync. Check your internet connection and health permissions, then retry. You can also log activity manually."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Link href="/track" className="text-sm underline" onClick={() => setEmptyPromptOpen(false)} data-testid="link-sync-settings">
            Review connected sources and permissions
          </Link>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-empty-cancel">Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setEmptyPromptOpen(false); void runDeviceSync(); }} data-testid="button-sync-retry">
              Retry sync
            </AlertDialogAction>
            <AlertDialogAction
              onClick={() => {
                setEmptyPromptOpen(false);
                setLogOpen(true);
              }}
              data-testid="button-empty-log-manually"
            >
              Log manually
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
