import { useState, useEffect, useRef } from "react";
import { Switch, Route, Redirect, useLocation } from "wouter";
import { queryClient, apiRequest } from "./lib/queryClient";
import { QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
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
import Messages from "@/pages/Messages";
import ChallengeArchive from "@/pages/ChallengeArchive";
import ForYou from "@/pages/ForYou";
import Landing from "@/pages/Landing";
import JoinTeam from "@/pages/JoinTeam";
import NotFound from "@/pages/not-found";
import OnboardingTutorial from "@/components/OnboardingTutorial";
import ProfileCompletionGate from "@/components/ProfileCompletionGate";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { useAutoHealthSync } from "@/hooks/use-auto-health-sync";
import { useSwipeBack } from "@/hooks/use-swipe-back";
import { initPushNotifications, setActivePushUser } from "@/lib/pushNotifications";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { Capacitor } from "@capacitor/core";
import { SplashScreen } from "@capacitor/splash-screen";
import { App as CapApp } from "@capacitor/app";

// Clerk imports
import {
  ClerkProvider,
  SignIn,
  SignUp,
  useClerk,
  useAuth as useClerkAuth,
} from "@clerk/react";
import { publishableKeyFromHost } from "@clerk/react/internal";
import { shadcn } from "@clerk/themes";

const isNative = Capacitor.isNativePlatform();

// ── Clerk configuration ───────────────────────────────────────────────────────
// REQUIRED — resolves the key from window.location.hostname so the same build
// serves multiple Clerk custom domains. Do not inline the env var.
const clerkPubKey = publishableKeyFromHost(
  window.location.hostname,
  import.meta.env.VITE_CLERK_PUBLISHABLE_KEY,
);

// REQUIRED — empty in dev (Clerk hits FAPI directly), auto-set in prod.
// Do NOT gate on import.meta.env.PROD — the empty dev value is intentional.
const clerkProxyUrl = import.meta.env.VITE_CLERK_PROXY_URL;

const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");

// Clerk passes full paths to routerPush/routerReplace; wouter's setLocation
// prepends the base — strip it to avoid doubling.
function stripBase(path: string): string {
  return basePath && path.startsWith(basePath)
    ? path.slice(basePath.length) || "/"
    : path;
}

// FayaFlex-branded Clerk appearance (Tailwind v3 — no cssLayerName needed)
const clerkAppearance = {
  theme: shadcn,
  options: {
    logoPlacement: "inside" as const,
    logoLinkUrl: basePath || "/",
    logoImageUrl: `${window.location.origin}${basePath}/logo.svg`,
  },
  variables: {
    colorPrimary: "#00A63E",
    colorForeground: "#111827",
    colorMutedForeground: "#6b7280",
    colorDanger: "#ef4444",
    colorBackground: "#ffffff",
    colorInput: "#f9fafb",
    colorInputForeground: "#111827",
    colorNeutral: "#d1fae5",
    fontFamily: "system-ui, -apple-system, sans-serif",
    borderRadius: "10px",
  },
  elements: {
    rootBox: "w-full flex justify-center",
    cardBox: "bg-white rounded-2xl w-[440px] max-w-full overflow-hidden shadow-lg",
    card: "!shadow-none !border-0 !bg-transparent !rounded-none",
    footer: "!shadow-none !border-0 !bg-transparent !rounded-none",
    headerTitle: "text-gray-900 font-semibold",
    headerSubtitle: "text-gray-500",
    socialButtonsBlockButtonText: "text-gray-700",
    formFieldLabel: "text-gray-700 font-medium",
    footerActionLink: "text-green-600 hover:text-green-700",
    footerActionText: "text-gray-500",
    dividerText: "text-gray-400",
    identityPreviewEditButton: "text-green-600",
    formFieldSuccessText: "text-green-600",
    alertText: "text-gray-700",
    logoBox: "flex justify-center",
    logoImage: "h-12 w-auto",
    socialButtonsBlockButton: "border border-gray-200 hover:bg-gray-50",
    formButtonPrimary: "bg-green-600 hover:bg-green-700 text-white",
    formFieldInput: "border-gray-300 rounded-[10px]",
    footerAction: "bg-transparent",
    dividerLine: "bg-gray-200",
    alert: "border-red-200 bg-red-50",
    otpCodeFieldInput: "border-gray-300",
    formFieldRow: "",
    main: "",
  },
};

// ── Sign-in / Sign-up pages ───────────────────────────────────────────────────
function SignInPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-green-50/50 dark:bg-green-950/20 px-4">
      <SignIn
        routing="path"
        path={`${basePath}/sign-in`}
        signUpUrl={`${basePath}/sign-up`}
      />
    </div>
  );
}

function SignUpPage() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-green-50/50 dark:bg-green-950/20 px-4">
      <SignUp
        routing="path"
        path={`${basePath}/sign-up`}
        signInUrl={`${basePath}/sign-in`}
      />
    </div>
  );
}

// ── Cache invalidator when Clerk user changes ─────────────────────────────────
function ClerkQueryClientCacheInvalidator() {
  const { addListener } = useClerk();
  const qc = useQueryClient();
  const prevUserIdRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const unsubscribe = addListener(({ user }) => {
      const userId = user?.id ?? null;
      if (
        prevUserIdRef.current !== undefined &&
        prevUserIdRef.current !== userId
      ) {
        qc.clear();
      }
      prevUserIdRef.current = userId;
    });
    return unsubscribe;
  }, [addListener, qc]);

  return null;
}

// ── Team type ─────────────────────────────────────────────────────────────────
type Team = {
  id: number;
  name: string;
  memberCount: number;
};

// ── App route switch ──────────────────────────────────────────────────────────
function AppRouter() {
  const { user, isLoading } = useAuth();

  const { data: teams = [], isLoading: isLoadingTeams } = useQuery<Team[] | null>({
    queryKey: ['/api/teams'],
    queryFn: getQueryFn({ on401: "returnNull" }),
    enabled: !!user,
  });

  if (isLoading || !user) {
    return (
      <Switch>
        {/* Keep /auth for native mobile; web redirects in the outer Switch */}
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

  if (isLoadingTeams) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="inline-block animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
          <p className="mt-4 text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  const skipKey = user ? `fayaflex_skip_team_${user.id}` : '';
  const hasSkippedTeam = skipKey && localStorage.getItem(skipKey) === 'true';

  if (!teams || teams.length === 0) {
    if (!hasSkippedTeam) {
      return (
        <Switch>
          <Route path="/auth"><Redirect to="/" /></Route>
          <Route path="/team-selection" component={TeamSelection} />
          <Route path="/" component={TeamSelection} />
          <Route component={TeamSelection} />
        </Switch>
      );
    }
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

// ── Authenticated app shell ───────────────────────────────────────────────────
function AuthenticatedApp() {
  const { user, isLoading } = useAuth();
  const { isLoaded: clerkIsLoaded, isSignedIn } = useClerkAuth();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [, setLocation] = useLocation();

  // Handle deep links via fayaflex:// custom URL scheme (native only)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let listener: any;
    CapApp.addListener("appUrlOpen", (event) => {
      try {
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

  useAutoHealthSync();
  useSwipeBack();

  useEffect(() => {
    if (user) {
      setActivePushUser(user.id);
      const t = setTimeout(() => {
        initPushNotifications().catch((e) => console.warn("[Push] init failed:", e));
      }, 3000);
      return () => clearTimeout(t);
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      const onboardingKey = `fayaflex_onboarding_seen_${user.id}`;
      if (!localStorage.getItem(onboardingKey)) {
        setShowOnboarding(true);
      }
    }
  }, [user]);

  // Handle pending team join after login/register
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

  // Handle team creation draft after registration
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
      localStorage.setItem(`fayaflex_onboarding_seen_${user.id}`, "true");
    }
    setShowOnboarding(false);
  };

  // Show the spinner ONLY when Clerk confirms the user IS signed in but local
  // profile is still fetching. For unauthenticated visitors (or while Clerk is
  // still initializing), show public routes immediately so the landing page
  // renders without a stuck loading screen.
  const showSpinner = isNative
    ? isLoading && !user
    : (isLoading && !user && isSignedIn === true);

  if (showSpinner) {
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
    // Clerk has either confirmed no session, or hasn't initialized yet — either
    // way, we render the public-facing routes optimistically. When Clerk finishes
    // loading for an authenticated user, this re-renders and the spinner shows
    // briefly before the app shell takes over.
    return (
      <>
        <AppRouter />
        <Toaster />
      </>
    );
  }

  return (
    <>
      {showOnboarding && (
        <OnboardingTutorial
          onComplete={handleOnboardingComplete}
          onSkip={handleOnboardingComplete}
        />
      )}
      {!showOnboarding && <ProfileCompletionGate user={user} />}
      <div
        className="min-h-screen bg-background"
        style={{ paddingBottom: 'calc(4rem + env(safe-area-inset-bottom, 0px) + 0.5rem)' }}
      >
        <main className="min-h-screen">
          <AppRouter />
        </main>
        <BottomNavigation />
      </div>
      <Toaster />
    </>
  );
}

// ── Foreground push notification banner ──────────────────────────────────────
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

// ── ClerkProvider wrapper with wouter routing integration ─────────────────────
function ClerkProviderWithApp() {
  const [, setLocation] = useLocation();

  return (
    <ClerkProvider
      publishableKey={clerkPubKey}
      proxyUrl={clerkProxyUrl}
      appearance={clerkAppearance}
      signInUrl={`${basePath}/sign-in`}
      signUpUrl={`${basePath}/sign-up`}
      routerPush={(to) => setLocation(stripBase(to))}
      routerReplace={(to) => setLocation(stripBase(to), { replace: true })}
    >
      <QueryClientProvider client={queryClient}>
        <ClerkQueryClientCacheInvalidator />
        <TooltipProvider>
          <AuthProvider>
            <ForegroundPushBanner />
            <Switch>
              {/* REQUIRED: /*? catches both bare URL and Clerk OAuth sub-paths */}
              <Route path="/sign-in/*?" component={SignInPage} />
              <Route path="/sign-up/*?" component={SignUpPage} />
              {/* On web, /auth redirects to Clerk's sign-in; native keeps AuthPage */}
              <Route path="/auth">
                {isNative ? <AuthPage /> : <Redirect to="/sign-in" />}
              </Route>
              {/* Catch-all: AuthenticatedApp handles all other routes */}
              <Route>
                <AuthenticatedApp />
              </Route>
            </Switch>
          </AuthProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </ClerkProvider>
  );
}

// ── Root app ──────────────────────────────────────────────────────────────────
function App() {
  useEffect(() => {
    if (Capacitor.isNativePlatform()) {
      SplashScreen.hide();
    }
  }, []);

  return <ClerkProviderWithApp />;
}

export default App;
