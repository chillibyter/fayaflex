import { createContext, ReactNode, useContext } from "react";
import {
  useQuery,
  useMutation,
  UseMutationResult,
} from "@tanstack/react-query";
import { useClerk, useAuth as useClerkAuth } from "@clerk/react";
import { Capacitor } from "@capacitor/core";
import { insertUserSchema, type User, type InsertUser } from "@shared/schema";
import { getQueryFn, apiRequest, queryClient, setAuthToken, clearAuthToken } from "../lib/queryClient";
import { useToast } from "@/hooks/use-toast";

const isNative = Capacitor.isNativePlatform();

type AuthContextType = {
  user: User | null;
  isLoading: boolean;
  error: Error | null;
  loginMutation: UseMutationResult<User, Error, LoginData>;
  logoutMutation: UseMutationResult<void, Error, void>;
  registerMutation: UseMutationResult<User, Error, InsertUser>;
};

type LoginData = {
  username: string;
  password: string;
};

type AuthResponse = User & { token?: string };

export const AuthContext = createContext<AuthContextType | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { toast } = useToast();

  // Clerk hooks — used for web auth state
  const { isLoaded, isSignedIn } = useClerkAuth();
  const { signOut } = useClerk();

  // Fetch the full local user profile.
  // - Web: only query once Clerk has validated the session (avoids 401 race)
  // - Native: always query; JWT Bearer token is sent via Authorization header
  const {
    data: user,
    error,
    isLoading,
  } = useQuery<User | undefined, Error>({
    queryKey: ["/api/auth/user"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    staleTime: 0,
    enabled: isNative ? true : (isLoaded && isSignedIn === true),
  });

  // loginMutation — used by mobile native (web uses Clerk's sign-in page)
  const loginMutation = useMutation({
    mutationFn: async (credentials: LoginData) => {
      const res = await apiRequest("POST", "/api/login", credentials);
      const response = await res.json();
      if (response.token) {
        await setAuthToken(response.token);
      }
      return response;
    },
    onSuccess: (response: AuthResponse) => {
      queryClient.setQueryData(["/api/auth/user"], response);
      toast({
        title: "Welcome back!",
        description: `Logged in as ${response.username}`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Login failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // registerMutation — used by mobile native (web uses Clerk's sign-up page)
  const registerMutation = useMutation({
    mutationFn: async (credentials: InsertUser) => {
      const res = await apiRequest("POST", "/api/register", credentials);
      const response = await res.json();
      if (response.token) {
        await setAuthToken(response.token);
      }
      return response;
    },
    onSuccess: (response: AuthResponse) => {
      queryClient.setQueryData(["/api/auth/user"], response);
      toast({
        title: "Account created!",
        description: `Welcome, ${response.username}!`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Registration failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // logoutMutation — Clerk signOut on web, POST /api/logout on native
  const logoutMutation = useMutation({
    mutationFn: async () => {
      // Best-effort: unregister push token before clearing session
      try {
        const { disablePushNotifications } = await import("@/lib/pushNotifications");
        await disablePushNotifications();
      } catch {}

      // Clear query cache before navigating away
      queryClient.setQueryData(["/api/auth/user"], null);
      await clearAuthToken();

      if (isNative) {
        await apiRequest("POST", "/api/logout");
      } else {
        // Clerk manages the browser session; signOut clears the cookie and redirects
        await signOut({ redirectUrl: "/" });
      }
    },
    onSuccess: () => {
      queryClient.clear();
      if (isNative) {
        toast({
          title: "Logged out",
          description: "You've been successfully logged out",
        });
      }
      // Web: Clerk's signOut already navigated to "/" — no toast needed
    },
    onError: (error: Error) => {
      toast({
        title: "Logout failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <AuthContext.Provider
      value={{
        user: user ?? null,
        // Web: loading until Clerk has validated session AND user profile is fetched
        // Native: loading is just the query state
        isLoading: isNative ? isLoading : (!isLoaded || isLoading),
        error,
        loginMutation,
        logoutMutation,
        registerMutation,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
