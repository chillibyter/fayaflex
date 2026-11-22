import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/use-auth";
import { useGlobalChallenge, useGlobalChallenges } from "@/hooks/use-global-challenges";
import { useChallengeHeroClock } from "@/hooks/use-challenge-hero-clock";
import { heroPhase, selectHeroChallenge } from "@/lib/challenge-hero";
import { ChallengeHeroCard } from "@/components/ChallengeHeroCard";

/** Ready for Home placement in Task26; intentionally not mounted there yet.
 * Remount on account changes; hooks themselves also use account-keyed caches. */
export function GlobalChallengeHeroCard() {
  const auth = useAuth();
  const client = useQueryClient();
  if (auth.isLoading) return <ChallengeHeroCard state="loading" />;
  if (auth.error || !auth.user?.id) return <ChallengeHeroCard state="error"
    onRetry={() => { void client.invalidateQueries({ queryKey: ["/api/auth/user"], exact: true }); }} />;
  return <AccountChallengeHero key={auth.user.id} userId={auth.user.id} />;
}

function AccountChallengeHero({ userId }: { userId: string }) {
  const now = useChallengeHeroClock();
  const list = useGlobalChallenges();
  // Never use cached data after an error or a mismatched response identity.
  const verifiedList = !list.isError && list.data?.currentUserId === userId ? list.data : null;
  const selected = verifiedList ? selectHeroChallenge(verifiedList.challenges, now) : null;
  const detail = useGlobalChallenge(selected?.id ?? "");
  const retry = () => {
    if (!verifiedList || list.isError) void list.refetch();
    else if (selected) void detail.refetch();
    else void list.refetch();
  };
  if (list.isError || (list.data && list.data.currentUserId !== userId)) {
    return <ChallengeHeroCard state="error" onRetry={retry} />;
  }
  if (!verifiedList) return <ChallengeHeroCard state="loading" />;
  if (!selected) return <ChallengeHeroCard state="empty" />;
  if (detail.isError) return <ChallengeHeroCard state="error" onRetry={retry} />;
  if (!detail.data) return <ChallengeHeroCard state="loading" />;
  const data = detail.data;
  if (data.challenge.id !== selected.id || !heroPhase(data.challenge, now)
    || (data.entry && data.entry.userId !== userId)) {
    return <ChallengeHeroCard state="error" onRetry={retry} />;
  }
  return <ChallengeHeroCard state="ready" detail={data} userId={userId} now={now} />;
}

export default GlobalChallengeHeroCard;
