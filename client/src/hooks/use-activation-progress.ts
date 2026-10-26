import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { activationProgressSchema, ProgressRequestError } from "@/lib/growth-progress";

export function useActivationProgress(userId: string) {
  return useQuery({
    queryKey: ["/api/activation/progress", userId],
    queryFn: async () => {
      try {
        const response = await apiRequest("GET", "/api/activation/progress");
        return activationProgressSchema.parse(await response.json());
      } catch (error) {
        throw new ProgressRequestError(error);
      }
    },
    enabled: !!userId,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
  });
}
