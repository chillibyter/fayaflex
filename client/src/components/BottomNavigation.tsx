import { useLocation, Link } from "wouter";
import { useEffect, useState } from "react";
import { Home, User, Trophy, Users, Plus } from "lucide-react";
import LogSheet from "@/components/LogSheet";
import { trackEvent } from "@/lib/analytics";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const leftItems = [
  { path: "/", label: "Home", icon: Home },
  { path: "/leaderboard", label: "Leaderboard", icon: Trophy },
];

const rightItems = [
  { path: "/teams", label: "Teams", icon: Users },
  { path: "/profile", label: "Profile", icon: User },
];

export default function BottomNavigation() {
  const [location] = useLocation();
  const { toast } = useToast();

  const [logOpen, setLogOpen] = useState(false);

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

  const isActive = (path: string) => {
    if (path === "/") return location === "/";
    return location.startsWith(path);
  };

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

          {/* The Log chooser is consistent across platforms and connections. */}
          <div className="flex flex-col items-center justify-center min-w-[72px]">
            <button
              type="button"
              onClick={() => setLogOpen(true)}
              aria-label="Log activity"
              aria-haspopup="dialog"
              aria-expanded={logOpen}
              data-testid="button-log-activity"
              className="-mt-6 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center active-elevate-2"
              style={{ WebkitTapHighlightColor: "transparent", touchAction: "manipulation" }}
            >
              <Plus className="h-7 w-7 stroke-[2.5px]" aria-hidden="true" />
            </button>
            <span className="text-[10px] text-muted-foreground font-medium mt-0.5">
              Log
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

      <LogSheet open={logOpen} onOpenChange={setLogOpen} />
    </>
  );
}
