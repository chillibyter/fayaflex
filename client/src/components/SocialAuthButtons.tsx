import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { setAuthToken } from "@/lib/authStorage";
import { useLocation } from "wouter";
import { SiGoogle, SiApple } from "react-icons/si";
import { Loader2 } from "lucide-react";
import { trackEvent } from "@/lib/analytics";

declare global {
  interface Window {
    google?: any;
    AppleID?: any;
  }
}

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const GSI_SRC = "https://accounts.google.com/gsi/client";

// The web Apple Service ID (NOT the iOS bundle ID). This must match the
// APPLE_SIGN_IN_SERVICE_ID secret on the server, which is what the server
// uses to validate the audience claim of identity tokens issued for web.
const APPLE_SERVICE_ID = "com.fayaflex.app.web";
const APPLE_REDIRECT_URI = `${typeof window !== "undefined" ? window.location.origin : ""}/api/auth/apple/callback`;
const APPLE_JS_SRC = "https://appleid.cdn-apple.com/appleauth/static/jsapi/appleid/1/en_US/appleid.auth.js";

let appleLoadingPromise: Promise<void> | null = null;
function loadAppleIdScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.AppleID?.auth) return Promise.resolve();
  if (appleLoadingPromise) return appleLoadingPromise;
  appleLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${APPLE_JS_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Apple sign-in")));
      return;
    }
    const s = document.createElement("script");
    s.src = APPLE_JS_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load Apple sign-in"));
    document.head.appendChild(s);
  });
  return appleLoadingPromise;
}

const isNativePlatform = Capacitor.isNativePlatform();
const platform = Capacitor.getPlatform();
const isIOS = platform === "ios";
const isAndroid = platform === "android";

let gsiLoadingPromise: Promise<void> | null = null;
function loadGoogleIdentityScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.accounts?.id) return Promise.resolve();
  if (gsiLoadingPromise) return gsiLoadingPromise;
  gsiLoadingPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${GSI_SRC}"]`);
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Google sign-in")));
      return;
    }
    const s = document.createElement("script");
    s.src = GSI_SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load Google sign-in"));
    document.head.appendChild(s);
  });
  return gsiLoadingPromise;
}

type Props = {
  /** Optional copy override, e.g. "Sign up with" vs "Continue with". */
  mode?: "login" | "signup";
};

type SocialMethod = "google" | "apple";
type SocialAttempt = {
  method: SocialMethod;
  intent: "login" | "signup";
  processing: boolean;
  settled: boolean;
};

export default function SocialAuthButtons({ mode = "login" }: Props) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [googleReady, setGoogleReady] = useState(isNativePlatform);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [appleBusy, setAppleBusy] = useState(false);
  const initializedRef = useRef(false);
  const attemptRef = useRef<SocialAttempt | null>(null);
  const intentRef = useRef(mode);
  intentRef.current = mode;
  const [googleUnavailable, setGoogleUnavailable] = useState(false);

  // Providers may return an existing account even from the signup screen.
  const verb = "Continue with";

  function beginAttempt(method: SocialMethod) {
    if (attemptRef.current && !attemptRef.current.settled) return false;
    attemptRef.current = { method, intent: intentRef.current, processing: false, settled: false };
    trackEvent("auth_started", { method, intent: intentRef.current });
    return true;
  }

  function finishAttempt(method: SocialMethod, outcome: "completed" | "failed" | "cancelled") {
    const attempt = attemptRef.current;
    if (!attempt || attempt.method !== method || attempt.settled) return;
    attempt.settled = true;
    trackEvent(`auth_${outcome}`, { method, intent: attempt.intent });
  }

  // Apple button is only meaningful on iOS native today; on the web it
  // requires an Apple Service ID + redirect-URL setup that's not wired yet.
  // Hide on Android entirely since Apple Sign-In is iOS/web only.
  const showAppleButton = isIOS || !isNativePlatform;

  // Initialize Google Identity Services on web. On native we use the
  // Capacitor plugin instead, which we initialize lazily on first tap.
  useEffect(() => {
    if (isNativePlatform) return;
    if (!GOOGLE_CLIENT_ID) return;
    let cancelled = false;
    loadGoogleIdentityScript()
      .then(() => {
        if (cancelled) return;
        if (!window.google?.accounts?.id) return;
        if (initializedRef.current) {
          setGoogleReady(true);
          return;
        }
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleCredential,
          ux_mode: "popup",
          auto_select: false,
        });
        initializedRef.current = true;
        setGoogleReady(true);
      })
      .catch(() => {
        if (!cancelled) setGoogleUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function postSocialLogin(method: SocialMethod, endpoint: string, body: Record<string, unknown>) {
    const res = await apiRequest("POST", endpoint, body);
    const user = await res.json();
    if (typeof user?.id !== "string" || !user.id) {
      throw new Error("Sign-in could not be confirmed. Please try again or use your password.");
    }
    if (user?.token) {
      await setAuthToken(user.token);
    }
    finishAttempt(method, "completed");
    queryClient.setQueryData(["/api/auth/user"], user);
    await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    toast({
      title: "Signed in",
      description: `Welcome${user?.firstName ? `, ${user.firstName}` : ""}!`,
    });
    setLocation("/");
    return user;
  }

  async function handleGoogleCredential(response: { credential?: string }) {
    const attempt = attemptRef.current;
    if (!attempt || attempt.method !== "google" || attempt.settled || attempt.processing) return;
    if (!response?.credential) {
      finishAttempt("google", "failed");
      setGoogleBusy(false);
      toast({
        title: "Google sign-in could not finish",
        description: "No credential was received. Try again or sign in with your password.",
        variant: "destructive",
      });
      return;
    }
    attempt.processing = true;
    try {
      await postSocialLogin("google", "/api/auth/google", { idToken: response.credential });
    } catch (err: any) {
      finishAttempt("google", "failed");
      toast({
        title: "Google sign-in failed",
        description: err?.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setGoogleBusy(false);
    }
  }

  async function startGoogleSignIn() {
    if (!beginAttempt("google")) return;
    const attempt = attemptRef.current;
    setGoogleBusy(true);

    // Native path — uses @southdevs/capacitor-google-auth which surfaces
    // the native Google account picker on iOS/Android and returns an
    // ID token signed by Google for our serverClientId.
    if (isNativePlatform) {
      try {
        const mod = await import("@southdevs/capacitor-google-auth");
        const GoogleAuth = (mod as any).GoogleAuth;
        try {
          await GoogleAuth.initialize?.({
            clientId: GOOGLE_CLIENT_ID,
            scopes: ["profile", "email"],
            grantOfflineAccess: true,
          });
        } catch {
          // initialize() is a no-op on iOS where config comes from plist
        }
        // The iOS native plugin requires both `scopes` AND `serverClientId`
        // to be passed at signIn() time (not just via initialize/config).
        // See plugin source:
        // node_modules/@southdevs/capacitor-google-auth/ios/Plugin/Plugin.swift:84,92
        const result = await GoogleAuth.signIn({
          scopes: ["profile", "email"],
          serverClientId: GOOGLE_CLIENT_ID,
        });
        const idToken: string | undefined =
          result?.authentication?.idToken || result?.idToken;
        if (!idToken) throw new Error("No ID token from Google.");
        if (attempt) attempt.processing = true;
        await postSocialLogin("google", "/api/auth/google", { idToken });
      } catch (err: any) {
        const msg = String(err?.message || err || "");
        const cancelled = !attempt?.processing
          && (/cancel/i.test(msg) || ["12501", "-5"].includes(String(err?.code)));
        finishAttempt("google", cancelled ? "cancelled" : "failed");
        if (!cancelled) {
          toast({
            title: "Google sign-in failed",
            description: msg || "Please try again.",
            variant: "destructive",
          });
        }
      } finally {
        setGoogleBusy(false);
      }
      return;
    }

    // Web path — Google Identity Services prompt.
    if (!googleReady || !window.google?.accounts?.id) {
      finishAttempt("google", "failed");
      setGoogleBusy(false);
      toast({ title: "Google sign-in unavailable", description: "Please sign in with your password or try again later." });
      return;
    }
    try {
      window.google.accounts.id.prompt((notification: any) => {
        if (attemptRef.current !== attempt || attempt?.settled) return;
        // Google can dismiss its prompt when it delivers a credential. That
        // is not a cancellation; the backend exchange owns the outcome.
        if (attemptRef.current?.processing
          || notification?.getDismissedReason?.() === "credential_returned") return;
        if (
          notification?.isNotDisplayed?.() ||
          notification?.isSkippedMoment?.() ||
          notification?.isDismissedMoment?.()
        ) {
          const reason = notification?.getSkippedReason?.() || notification?.getDismissedReason?.();
          const cancelled = ["user_cancel", "tap_outside", "cancel_called"].includes(reason);
          finishAttempt("google", cancelled ? "cancelled" : "failed");
          setGoogleBusy(false);
          if (!cancelled) {
            toast({ title: "Google sign-in unavailable", description: "Try again or use your password to continue." });
          }
        }
      });
    } catch {
      finishAttempt("google", "failed");
      setGoogleBusy(false);
      toast({ title: "Google sign-in failed", description: "Try again or sign in with your password.", variant: "destructive" });
    }
  }

  async function startAppleSignIn() {
    if (!beginAttempt("apple")) return;
    const attempt = attemptRef.current;
    setAppleBusy(true);

    // Native iOS path — uses @capacitor-community/apple-sign-in which
    // presents Apple's system sheet and returns an identityToken.
    if (isIOS) {
      try {
        const mod = await import("@capacitor-community/apple-sign-in");
        const SignInWithApple = (mod as any).SignInWithApple;
        const result = await SignInWithApple.authorize({
          clientId: "com.fayaflex.app",
          redirectURI: "https://fayaflex.com/api/auth/apple/callback",
          scopes: "email name",
          state: "auth",
        });
        const r = result?.response ?? result;
        const identityToken: string | undefined = r?.identityToken;
        if (!identityToken) throw new Error("No identity token from Apple.");
        if (attempt) attempt.processing = true;
        await postSocialLogin("apple", "/api/auth/apple", {
          identityToken,
          givenName: r?.givenName ?? null,
          familyName: r?.familyName ?? null,
        });
      } catch (err: any) {
        const msg = String(err?.message || err || "");
        const cancelled = !attempt?.processing
          && (/cancel|1001/i.test(msg) || String(err?.code) === "1001");
        finishAttempt("apple", cancelled ? "cancelled" : "failed");
        if (!cancelled) {
          toast({
            title: "Apple sign-in failed",
            description: msg || "Please try again.",
            variant: "destructive",
          });
        }
      } finally {
        setAppleBusy(false);
      }
      return;
    }

    // Web path — Apple JS SDK in popup mode returns the identity token
    // directly without going through a server-side OAuth code exchange.
    try {
      await loadAppleIdScript();
      if (!window.AppleID?.auth) throw new Error("Apple sign-in unavailable.");
      window.AppleID.auth.init({
        clientId: APPLE_SERVICE_ID,
        scope: "name email",
        redirectURI: APPLE_REDIRECT_URI,
        usePopup: true,
      });
      const data = await window.AppleID.auth.signIn();
      const identityToken: string | undefined = data?.authorization?.id_token;
      if (!identityToken) throw new Error("No identity token returned by Apple.");
      // `data.user` is only present on first sign-in (Apple convention).
      const givenName = data?.user?.name?.firstName ?? null;
      const familyName = data?.user?.name?.lastName ?? null;
      if (attempt) attempt.processing = true;
      await postSocialLogin("apple", "/api/auth/apple", {
        identityToken,
        givenName,
        familyName,
      });
    } catch (err: any) {
      const errCode = err?.error || "";
      const errMsg = String(err?.message || err || "");
      // Apple uses error codes like 'popup_closed_by_user' / 'user_cancelled_authorize'.
      const cancelled = !attempt?.processing && /cancel|popup_closed/i.test(errCode + " " + errMsg);
      finishAttempt("apple", cancelled ? "cancelled" : "failed");
      if (!cancelled) {
        toast({
          title: "Apple sign-in failed",
          description: errMsg || "Please try again.",
          variant: "destructive",
        });
      }
    } finally {
      setAppleBusy(false);
    }
  }

  // On native, we always render the buttons. On web, hide the entire block
  // if Google isn't configured (the Apple-on-web path also requires extra
  // setup, so there's nothing functional to show).
  if (!isNativePlatform && !GOOGLE_CLIENT_ID) return null;

  return (
    <div className="space-y-2" data-testid="social-auth-buttons">
      <Button
        type="button"
        variant="outline"
        className="w-full gap-2 rounded-[10px] border-gray-300 dark:border-gray-700"
        onClick={startGoogleSignIn}
        disabled={(!googleReady && !isNativePlatform) || googleBusy || appleBusy}
        data-testid="button-google-signin"
      >
        {googleBusy ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <SiGoogle className="w-4 h-4" />
        )}
        {googleBusy ? "Signing in..." : `${verb} Google`}
      </Button>

      {showAppleButton && (
        <Button
          type="button"
          variant="outline"
          className="w-full gap-2 rounded-[10px] border-gray-300 dark:border-gray-700"
          onClick={startAppleSignIn}
          disabled={appleBusy || googleBusy}
          data-testid="button-apple-signin"
        >
          {appleBusy ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <SiApple className="w-4 h-4" />
          )}
          {appleBusy ? "Signing in..." : `${verb} Apple`}
        </Button>
      )}

      {googleUnavailable && (
        <p className="text-xs text-muted-foreground" role="status">
          Google sign-in is unavailable right now. You can use your password below.
        </p>
      )}
      {mode === "signup" && (
        <p className="text-xs text-muted-foreground">
          Continue with your provider to create an account or sign in to an existing one.
        </p>
      )}

      <div className="relative py-1">
        <div className="absolute inset-0 flex items-center">
          <div className="w-full border-t border-border" />
        </div>
        <div className="relative flex justify-center">
          <span className="bg-card px-2 text-xs text-muted-foreground">or</span>
        </div>
      </div>
    </div>
  );
}
