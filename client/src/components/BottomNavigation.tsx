import { useLocation, Link } from "wouter";
import { useEffect, useState } from "react";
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

  // Garmin's OAuth callback redirects to "/", so this mounted navigation
  // receives the success marker even when the device card is not visible.
  useEffect(() => {
    const url = new URL(window.location.href);
    if (url.searchParams.get("garmin_connected") !== "1") return;
    url.searchParams.delete("garmin_connected");
    window.history.replaceState({}, "", url.toString());
    trackEvent("health_connected", { provider: "garmin_connect", location: "oauth_callback" });
    toast({ title: "Garmin Connected!", description: "Your Garmin account has been connected and your data is syncing." });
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
    setSyncing(true);
    let foundData = false;
    let syncedNative = false;
    let syncedGarmin = false;
    try {
      // Native health (Apple / Android / Huawei): pull today's data via the
      // health-service and POST to the same /api/devices/sync endpoint used
      // by the background auto-sync hook.
      if (nativeHealthConnected) {
        const available = await healthService.isAvailable();
        const provider = available ? await healthService.getProviderName() : null;
        if (provider) {
          const endDate = new Date();
          const startDate = new Date();
          startDate.setHours(0, 0, 0, 0);

          const [healthData, detailedWorkouts] = await Promise.all([
            healthService.getHealthData(startDate, endDate, (user as any)?.bmr),
            healthService.getDetailedWorkouts(1).catch(() => [] as any[]),
          ]);

          if (healthData.length > 0 || detailedWorkouts.length > 0) {
            const res = await apiRequest("POST", "/api/devices/sync", {
              provider,
              activities: healthData,
              workouts: detailedWorkouts,
            });
            if (res.ok) {
              const body = await res.json();
              if ((body?.synced ?? 0) > 0 || (body?.feedPosted ?? 0) > 0) {
                foundData = true;
                syncedNative = true;
              }
            }
          }
        }
      }

      // Garmin: server-side fetch for the past day.
      if (garminConnected) {
        try {
          const res = await apiRequest("POST", "/api/garmin/sync", { days: 1 });
          if (res.ok) {
            const body = await res.json().catch(() => ({} as any));
            if ((body?.synced ?? 0) > 0) {
              foundData = true;
              syncedGarmin = true;
            }
          }
        } catch {
          // ignore — fall through to the empty-state prompt
        }
      }

      invalidateTodayQueries();

      if (foundData) {
        trackEvent("health_sync_completed", {
          provider: syncedNative && syncedGarmin ? "multiple" : syncedGarmin ? "garmin_connect" : "native_health",
          location: "bottom_navigation",
          outcome: "data_synced",
        });
        toast({
          title: "Synced",
          description: "Latest activity pulled from your device.",
        });
      } else {
        // Nothing came back from the device — give the user a manual escape hatch.
        setEmptyPromptOpen(true);
      }
    } catch (error: any) {
      toast({
        title: "Sync failed",
        description: error?.message || "Couldn't reach your device.",
        variant: "destructive",
      });
    } finally {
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
            <AlertDialogTitle>No new workout data</AlertDialogTitle>
            <AlertDialogDescription>
              We didn't find any new activity on your connected device for today. Want to log it manually?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-empty-cancel">Not now</AlertDialogCancel>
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
