import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Challenge, GlobalChallengeDetails, GlobalChallengeInput, GlobalChallengesResponse } from "@shared/globalChallenge";
import { useAuth } from "@/hooks/use-auth";
import { trackEvent } from "@/lib/analytics";

export type GlobalChallenge = Challenge;
export type ChallengeInput = GlobalChallengeInput;
export type ChallengeList = GlobalChallengesResponse;
export type ChallengeDetails = GlobalChallengeDetails;

const base = "/api/global-challenges";
export function useGlobalChallenges() {
  const { user } = useAuth();
  return useQuery<ChallengeList>({
    queryKey: [base, user?.id],
    queryFn: async () => (await apiRequest("GET", base)).json(),
    // Re-verify even a recently cached account when switching back to it.
    enabled: !!user?.id, staleTime: 0, refetchInterval: 30000,
  });
}
export function useGlobalChallenge(id: string) {
  const { user } = useAuth();
  return useQuery<ChallengeDetails>({
    queryKey: [`${base}/${id}`, user?.id],
    queryFn: async () => (await apiRequest("GET", `${base}/${encodeURIComponent(id)}`)).json(),
    enabled: !!id && !!user?.id, staleTime: 0, refetchInterval: 30000,
  });
}
export function useMyTeams(enabled = true) {
  const { user } = useAuth();
  return useQuery<Array<{ id: string; name: string }>>({
    queryKey: ["/api/teams", "global-challenge-entry", user?.id],
    queryFn: async () => (await apiRequest("GET", "/api/teams")).json(),
    enabled: enabled && !!user?.id,
  });
}
export function useGlobalChallengeAction() {
  const { user } = useAuth();
  return useMutation({
    onMutate: () => ({ userId: user?.id }),
    mutationFn: async ({ method, path, data }: { method: string; path: string; data?: unknown }) => {
      const response = await apiRequest(method, `${base}${path}`, data);
      if (response.status === 204) return null;
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    },
    onSuccess: async (result, _variables, context) => {
      // Creation is a confirmed saved draft, not publication, editing or entry.
      if (_variables.method === "POST" && _variables.path === "" &&
          typeof result?.challenge?.id === "string" && result.challenge.id) {
        trackEvent("challenge_created", { location: "challenge", role: "owner" });
      }
      // Patch only the initiating account's cache and cancel stale reads.
      if (context?.userId && result?.challenge?.id &&
          Object.prototype.hasOwnProperty.call(result, "entry") &&
          (result.entry === null || result.entry?.userId === context.userId)) {
        const queryKey = [`${base}/${result.challenge.id}`, context.userId];
        await queryClient.cancelQueries({ queryKey, exact: true });
        queryClient.setQueryData(queryKey, result);
      }
      queryClient.invalidateQueries({ queryKey: [base] });
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      // Detail keys use a URL string rather than a segmented query key.
      queryClient.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[0] === "string" && queryKey[0].startsWith(`${base}/`) });
    },
  });
}