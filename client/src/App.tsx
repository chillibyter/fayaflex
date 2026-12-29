import { metaMeasurement } from "@/lib/metaMeasurement";
import { useState, useEffect } from "react";
import { usePushDestination } from "@/hooks/use-push-destination";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient, apiRequest } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import SyncCelebrationToast from "@/components/SyncCelebrationToast";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useToast } from "@/hooks/use-toast";
import BottomNavigation from "@/components/BottomNavigation";
import Dashboard from "@/pages/Dashboard";
import Home from "@/pages/Home";
import Stakes from "@/pages/Stakes";
import StakeDetail from "@/pages/StakeDetail";
import TrackActivity from "@/pages/TrackActivity";
import Leaderboard from "@/pages/Leaderboard";
import Teams from "@/pages/Teams";
import TeamLeaderboard from "@/pages/TeamLeaderboard";
import VictoryWall from "@/pages/VictoryWall";
import CreateTeam from "@/pages/CreateTeam";
import Profile from "@/pages/Profile";
import NotificationSettings from "@/pages/NotificationSettings";
import Notifications from "@/pages/Notifications";
import UserProfile from "@/pages/UserProfile";
import AuthPage from "@/pages/AuthPage";
import ResetPassword from "@/pages/ResetPassword";
import TeamSelection from "@/pages/TeamSelection";
import HowItWorks from "@/pages/HowItWorks";
import Support from "@/pages/Support";
import Privacy from "@/pages/Privacy";
import HealthData from "@/pages/HealthData";
import DeleteAccount from "@/pages/DeleteAccount";
import DailyChart from "@/pages/DailyChart";
import Challenges from "@/pages/Challenges";
import GlobalChallenges from "@/pages/GlobalChallenges";
import GrowthReview from "@/pages/GrowthReview";
import ActivationReport from "@/pages/ActivationReport";
import FunnelReport from "@/pages/FunnelReport";
import GlobalChallengeDetail from "@/pages/GlobalChallengeDetail";
import Messages from "@/pages/Messages";
import ChallengeArchive from "@/pages/ChallengeArchive";
import ForYou from "@/pages/ForYou";
import Landing from "@/pages/Landing";
import JoinTeam from "@/pages/JoinTeam";
import NotFound from "@/pages/not-found";
import OnboardingTutorial from "@/components/OnboardingTutorial";
import ProfileCompletionGate from "@/components/ProfileCompletionGate";
import ActivationChecklist from "@/components/ActivationChecklist";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useAutoHealthSync } from "@/hooks/use-auto-health-sync";
import { HealthPermissionPrompt } from "@/components/HealthPermissionPrompt";
import { useSwipeBack } from "@/hooks/use-swipe-back";
import { initPushNotifications, setActivePushUser } from "@/lib/pushNotifications";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { App as CapApp } from "@capacitor/app";

function Router() {
  const { user, isLoading } = useAuth();
  usePushDestination(!!user, isLoading);

  if (isLoading || !user) {
    return (
      <Switch>
        <Route path="/auth" component={AuthPage} />
        <Route path="/join/:code" component={JoinTeam} />
        <Route path="/reset-password" component={ResetPassword} />
        <Route path="/support" component={Support} />
        <Route path="/privacy" component={Privacy} />
        <Route path="/health-data" component={HealthData} />
        <Route path="/delete-account" component={DeleteAccount} />
        <Route path="/" component={Landing} />
        <Route component={Landing} />
      </Switch>
    );
  }

  return (
    <Switch>
      <Route path="/auth"><Redirect to="/" /></Route>
      <Route path="/" component={Home} />
      <Route path="/dashboard" component={Dashboard} />
      <Route path="/feed" component={ForYou} />
      <Route path="/stakes" component={Stakes} />
      <Route path="/stakes/:id" component={StakeDetail} />
      <Route path="/join/:code" component={JoinTeam} />
      <Route path="/daily-chart" component={DailyChart} />
      <Route path="/track" component={TrackActivity} />
      <Route path="/leaderboard" component={Leaderboard} />
      <Route path="/teams" component={Teams} />
      <Route path="/teams/:teamId/victory-wall" component={VictoryWall} />
      <Route path="/teams/:teamId" component={TeamLeaderboard} />
      <Route path="/create-team" component={CreateTeam} />
      <Route path="/profile" component={Profile} />
      <Route path="/users/:userId/profile" component={UserProfile} />
      <Route path="/challenges" component={Challenges} />
      <Route path="/global-challenges" component={GlobalChallenges} />
      <Route path="/growth-review" component={GrowthReview} />
      <Route path="/admin/activation" component={ActivationReport} />
      <Route path="/admin/funnel" component={FunnelReport} />
      <Route path="/global-challenges/:id" component={GlobalChallengeDetail} />
      <Route path="/challenge-archive" component={ChallengeArchive} />
      <Route path="/messages/:partnerId" component={Messages} />
      <Route path="/messages" component={Messages} />
      <Route path="/how-it-works" component={HowItWorks} />
      <Route path="/support" component={Support} />
      <Route path="/privacy" component={Privacy} />
      <Route path="/health-data" component={HealthData} />
      <Route path="/delete-account" component={DeleteAccount} />
      <Route path="/notifications/settings" component={NotificationSettings} />
      <Route path="/notifications" component={Notifications} />
      <Route path="/team-selection" component={TeamSelection} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AuthenticatedApp() {
  const { user, isLoading } = useAuth();
  const [onboardingCompletedFor, setOnboardingCompletedFor] = useState<string | null>(null);
  const [profileGateCompletedFor, setProfileGateCompletedFor] = useState<string | null>(null);
  const [, setLocation] = useLocation();

  const onboardingKey = user ? `fayaflex_onboarding_seen_${user.id}` : "";
  const showOnboarding = Boolean(
    user
      && onboardingCompletedFor !== user.id
      && localStorage.getItem(onboardingKey) !== "true",
  );
  const profileGateKey = user ? `fayaflex_profile_gate_complete_${user.id}` : "";
  const profileGateComplete = Boolean(
    user?.firstName
      && (
        user.townId
        || profileGateCompletedFor === user.id
        || localStorage.getItem(profileGateKey) === "true"
      ),
  );

  // Handle deep links opened via fayaflex:// custom URL scheme (native platforms only)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listener: any;
    CapApp.addListener("appUrlOpen", (event) => {
      try {
        // fayaflex://join/CODE  →  hostname = "join", pathname = "/CODE"
        const url = new URL(event.url);
        if (url.protocol === "fayaflex:" && url.hostname === "join") {
          const code = url.pathname.replace(/^\//, "");
          if (code) setLocation(`/join/${code}`);
        }
      } catch {
        // ignore malformed URLs
      }
    }).then((l) => { listener = l; });
    return () => { listener?.remove(); };
  }, [setLocation]);

  // Auto-sync health data when app is in use (native platforms only)
  useAutoHealthSync();
  
  // Enable swipe-right from left edge to go back
  useSwipeBack();

  // Initialize push notifications once user is authenticated. We also stamp
  // the active user id so push token / status keys in localStorage are
  // scoped per account (prevents cross-account leakage on shared devices).
  useEffect(() => {
    if (user) {
      setActivePushUser(user.id);
      // Slight delay so we don't request permission the moment the app opens —
      // user has had a chance to see the dashboard first
      const t = setTimeout(() => {
        initPushNotifications().catch((e) => console.warn("[Push] init failed:", e));
      }, 3000);
      return () => clearTimeout(t);
    }
  }, [user]);

  // Handle pending team join after login/register (set by JoinTeam page)
  useEffect(() => {
    if (!user) return;
    const raw = sessionStorage.getItem("fayaflex_pending_join");
    if (!raw) return;
    sessionStorage.removeItem("fayaflex_pending_join");
    try {
      const { code } = JSON.parse(raw);
      if (code) {
        apiRequest("POST", "/api/teams/join", { inviteCode: code })
          .then(() => queryClient.invalidateQueries({ queryKey: ["/api/teams"] }))
          .catch(() => {});
      }
    } catch {}
  }, [user]);

  // Handle team creation draft after registration (set by zero-login wizard)
  useEffect(() => {
    if (!user) return;
    const raw = sessionStorage.getItem("fayaflex_draft_team");
    if (!raw) return;
    sessionStorage.removeItem("fayaflex_draft_team");
    try {
      const { teamName, goalType } = JSON.parse(raw);
      if (teamName) {
        apiRequest("POST", "/api/teams", {
          name: teamName,
          description: goalType ? `${goalType.charAt(0).toUpperCase() + goalType.slice(1)} challenge` : undefined,
        })
          .then(() => queryClient.invalidateQueries({ queryKey: ["/api/teams"] }))
          .catch(() => {});
      }
    } catch {}
  }, [user]);

  const handleOnboardingComplete = () => {
    if (user) {
      localStorage.setItem(onboardingKey, "true");
      setOnboardingCompletedFor(user.id);
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="mt-4 text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Router />
        <Toaster />
      </>
    );
  }

  return (
    <>
      {showOnboarding && (
        <OnboardingTutorial
          onComplete={() => {
            if (localStorage.getItem(onboardingKey) !== "true") void metaMeasurement.record("tutorial");
            handleOnboardingComplete();
          }}
          onSkip={handleOnboardingComplete}
        />
      )}
      {!showOnboarding && !profileGateComplete && (
        <ProfileCompletionGate
          key={user.id}
          user={user}
          onComplete={() => setProfileGateCompletedFor(user.id)}
        />
      )}
      <ActivationChecklist
        key={`activation-${user.id}`}
        userId={user.id}
        blocked={showOnboarding || !profileGateComplete}
      />
      <div 
        className="min-h-screen bg-background"
        style={{ paddingBottom: 'calc(4rem + env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
      >
        <main className="min-h-screen">
          <Router />
        </main>
        <BottomNavigation />
      </div>
      <Toaster />
      {!showOnboarding && profileGateComplete && <HealthPermissionPrompt />}
      <SyncCelebrationToast key={`sync-celebration-${user.id}`} currentUserId={user.id} />
    </>
  );
}

function ForegroundPushBanner() {
  const { toast } = useToast();
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      toast({
        title: detail.title || "FayaFlex",
        description: detail.body || "",
      });
    };
    window.addEventListener("fayaflex:push", handler as EventListener);
    return () => window.removeEventListener("fayaflex:push", handler as EventListener);
  }, [toast]);
  return null;
}

function App() {
  useEffect(() => {
    // Hide splash screen when app is loaded (for native mobile apps)
    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide();
      void metaMeasurement.start();
    }
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <AuthProvider>
          <ForegroundPushBanner />
          <AuthenticatedApp />
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
