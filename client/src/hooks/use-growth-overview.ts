import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { growthOverviewSchema, ProgressRequestError } from "@/lib/growth-progress";

export function useGrowthOverview(userId: string | undefined) {
  return useQuery({
    queryKey: ["/api/growth/overview", userId],
    queryFn: async () => {
      try {
        const response = await apiRequest("GET", "/api/growth/overview");
        return growthOverviewSchema.parse(await response.json());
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
    placeholderData: undefined,
  });
}
