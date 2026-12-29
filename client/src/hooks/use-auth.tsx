import { metaMeasurement } from "@/lib/metaMeasurement";
import { createContext, ReactNode, useContext } from "react";
import {
  useQuery,
  useMutation,
  UseMutationResult,
} from "@tanstack/react-query";
import { insertUserSchema, type User, type InsertUser } from "@shared/schema";
import { getQueryFn, apiRequest, queryClient, setAuthToken, clearAuthToken } from "../lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { trackEvent } from "@/lib/analytics";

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
  const {
    data: user,
    error,
    isLoading,
  } = useQuery<User | undefined, Error>({
    queryKey: ["/api/auth/user"],
    queryFn: getQueryFn({ on401: "returnNull" }),
    staleTime: 0,
  });

  const loginMutation = useMutation({
    onMutate: () => {
      trackEvent("auth_started", { method: "password", intent: "login" });
    },
    mutationFn: async (credentials: LoginData) => {
      const res = await apiRequest("POST", "/api/login", credentials);
      const response = await res.json();
      if (typeof response?.id !== "string" || !response.id) {
        throw new Error("Sign-in could not be confirmed. Please try again.");
      }
      if (response.token) {
        await setAuthToken(response.token);
      }
      return response;
    },
    onSuccess: (response: AuthResponse) => {
      trackEvent("auth_completed", { method: "password", intent: "login" });
      queryClient.setQueryData(["/api/auth/user"], response);
      toast({
        title: "Welcome back!",
        description: `Logged in as ${response.username}`,
      });
    },
    onError: (error: Error) => {
      trackEvent("auth_failed", { method: "password", intent: "login" });
      toast({
        title: "Login failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const registerMutation = useMutation({
    onMutate: () => {
      trackEvent("auth_started", { method: "password", intent: "signup" });
    },
    mutationFn: async (credentials: InsertUser) => {
      const res = await apiRequest("POST", "/api/register", credentials);
      const response = await res.json();
      if (typeof response?.id !== "string" || !response.id) {
        throw new Error("Account setup could not be confirmed. Please try again.");
      }
      if (response.token) {
        await setAuthToken(response.token);
      }
      return response;
    },
    onSuccess: (response: AuthResponse) => {
      void metaMeasurement.record("registration");
      trackEvent("auth_completed", { method: "password", intent: "signup" });
      queryClient.setQueryData(["/api/auth/user"], response);
      toast({
        title: "Account created!",
        description: `Welcome, ${response.username}!`,
      });
    },
    onError: (error: Error) => {
      trackEvent("auth_failed", { method: "password", intent: "signup" });
      toast({
        title: "Registration failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const logoutMutation = useMutation({
    mutationFn: async () => {
      // Best-effort: unregister this device's push token before clearing session
      try {
        const { disablePushNotifications } = await import("@/lib/pushNotifications");
        await disablePushNotifications();
      } catch {}
      await apiRequest("POST", "/api/logout");
      await clearAuthToken();
    },
    onSuccess: () => {
      queryClient.setQueryData(["/api/auth/user"], null);
      toast({
        title: "Logged out",
        description: "You've been successfully logged out",
      });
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
        isLoading,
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
