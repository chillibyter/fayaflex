import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { Challenge, GlobalChallengeDetails, GlobalChallengeInput, GlobalChallengesResponse } from "@shared/globalChallenge";

export type GlobalChallenge = Challenge;
export type ChallengeInput = GlobalChallengeInput;
export type ChallengeList = GlobalChallengesResponse;
export type ChallengeDetails = GlobalChallengeDetails;

const base = "/api/global-challenges";
export function useGlobalChallenges() {
  return useQuery<ChallengeList>({ queryKey: [base], staleTime: 15000, refetchInterval: 30000 });
}
export function useGlobalChallenge(id: string) {
  return useQuery<ChallengeDetails>({ queryKey: [`${base}/${id}`], enabled: !!id, staleTime: 15000, refetchInterval: 30000 });
}
export function useMyTeams(enabled = true) {
  return useQuery<Array<{ id: string; name: string }>>({ queryKey: ["/api/teams"], enabled });
}
export function useGlobalChallengeAction() {
  return useMutation({
    mutationFn: async ({ method, path, data }: { method: string; path: string; data?: unknown }) => {
      const response = await apiRequest(method, `${base}${path}`, data);
      if (response.status === 204) return null;
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [base] });
      queryClient.invalidateQueries({ queryKey: ["/api/teams"] });
      // Detail keys use a URL string rather than a segmented query key.
      queryClient.invalidateQueries({ predicate: ({ queryKey }) => typeof queryKey[0] === "string" && queryKey[0].startsWith(`${base}/`) });
    },
  });
}