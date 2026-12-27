import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useInfiniteQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { formatDistanceToNow } from "date-fns";
import { apiRequest } from "@/lib/queryClient";
import { trackEvent } from "@/lib/analytics";
import { teamFeedPageSchema, reactionSummarySchema, type TeamFeedItem, type TeamFeedPage } from "@shared/teamEvents";
import TeamEventCard, { type TeamEventCardVariant } from "@/components/TeamEventCard";
import ReactionBar, { type Reaction } from "@/components/ReactionBar";
import { PulseButton } from "@/components/ui/pulse-button";
import { Skeleton } from "@/components/ui/skeleton";

type FeedPost = Extract<TeamFeedItem, { type: "post" }>["post"];
interface TeamFeedProps {
  currentUserId: string;
  /** Show only this member's own posts (no team events). */
  authorId?: string;
  /** Visible heading; defaults to "Team timeline". */
  title?: string;
  emptyText?: string;
  pageSize?: number;
  /** Optional element shown next to the heading (e.g. "See all"). */
  headerAction?: ReactNode;
  renderPost: (post: FeedPost, reactions: ReactNode, context: { isLatestPostToday: boolean }) => ReactNode;
}
const stack: CSSProperties = { display: "flex", flexDirection: "column", gap: "var(--space-4)" };
const panel: CSSProperties = {
  ...stack, padding: "var(--space-5)", background: "var(--surface)",
  color: "var(--ink)", borderRadius: "var(--radius-md)", boxShadow: "var(--shadow-sm)",
};
const variants: Record<string, TeamEventCardVariant> = {
  personal_record: "flame", rank_change: "rank", join: "join", challenge_start: "default",
};

/** Mixed, server-ordered timeline. Key both the cache and local state by viewer. */
export default function TeamFeed(props: TeamFeedProps) {
  return props.currentUserId
    ? <AccountTeamFeed key={`${props.currentUserId}:${props.authorId ?? "all"}`} {...props} />
    : null;
}

function AccountTeamFeed({
  currentUserId, renderPost, authorId, title = "Team timeline", emptyText, pageSize = 12, headerAction,
}: TeamFeedProps) {
  const qc = useQueryClient();
  const queryKey = useMemo(
    () => ["/api/feed", "team-feed", currentUserId, authorId ?? "all"] as const,
    [currentUserId, authorId],
  );
  const [pendingSaves, setPendingSaves] = useState(0);
  const writes = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const feed = useInfiniteQuery({
    queryKey,
    // Invalidations during writes are deferred until all saves have settled.
    enabled: pendingSaves === 0,
    initialPageParam: null as TeamFeedPage["nextCursor"],
    queryFn: async ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(pageSize) });
      if (authorId) params.set("author", authorId);
      if (pageParam) {
        params.set("before", pageParam.before);
        params.set("beforeKey", pageParam.beforeKey);
      }
      const response = await apiRequest("GET", `/api/team-feed?${params}`);
      return teamFeedPageSchema.parse(await response.json());
    },
    getNextPageParam: page => page.nextCursor ?? undefined,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });
  const items = useMemo(() => {
    const seen = new Set<string>();
    return (feed.data?.pages.flatMap(page => page.items) ?? []).filter(item => {
      const key = `${item.type}:${item.id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [feed.data]);
  const latestToday = new Set<string>();
  const latestTodayIds = new Set<string>();
  const today = new Date().toISOString().slice(0, 10);
  for (const item of items) {
    if (item.type !== "post" || !item.post.createdAt.startsWith(today) || latestToday.has(item.post.userId)) continue;
    latestToday.add(item.post.userId);
    latestTodayIds.add(item.id);
  }

  async function persist(item: TeamFeedItem, reaction: Reaction | null) {
    writes.current += 1;
    setPendingSaves(writes.current);
    try {
      await qc.cancelQueries({ queryKey, exact: true });
      const response = await apiRequest("PUT", `/api/team-feed/${item.type}/${encodeURIComponent(item.id)}/reaction`, { reaction });
      const result = await response.json();
      const summary = reactionSummarySchema.parse(result);
      if (summary.selection !== reaction) throw new Error("Unconfirmed reaction");
      // Older servers can confirm the selection but not whether this PUT changed it.
      if (result.changed === true) {
        trackEvent(reaction ? "reaction_added" : "reaction_removed", {
          reaction: reaction ?? "none", item_type: item.type, location: "team_feed",
        });
      }
      const needsRefresh = qc.getQueryState(queryKey)?.isInvalidated;
      // Patch every occurrence, never refetch over another pending reaction.
      qc.setQueryData<InfiniteData<TeamFeedPage>>(queryKey, old => old ? {
        ...old,
        pages: old.pages.map(page => ({
          ...page,
          items: page.items.map(entry => entry.type === item.type && entry.id === item.id
            ? { ...entry, reactions: summary } : entry),
        })),
      } : old);
      if (needsRefresh) {
        // Do not swallow a compose/delete/comment invalidation while patching.
        void qc.invalidateQueries({ queryKey, exact: true, refetchType: "none" });
      }
    } finally {
      writes.current -= 1;
      if (mounted.current) setPendingSaves(writes.current);
    }
  }

  const unavailable = feed.isError && !feed.data;
  const notTeammates = unavailable && !!authorId && /^403:/.test(feed.error?.message ?? "");
  const busy = feed.isFetching || pendingSaves > 0;
  return (
    <section style={stack} aria-label={title} data-testid={authorId ? "personal-feed" : "team-feed"}>
      <div className="flex flex-wrap items-center justify-between" style={{ gap: "var(--space-3)" }}>
        <h2 className="heading-md">{title}</h2>
        {headerAction ?? (
          <PulseButton variant="ghost" size="sm" disabled={busy} onClick={() => {
            if (!writes.current && !feed.isFetching) void feed.refetch();
          }}>{authorId ? "Refresh posts" : "Refresh timeline"}</PulseButton>
        )}
      </div>
      {feed.isPending ? (
        <div style={stack} aria-busy="true" data-testid="team-feed-loading">
          <p role="status">Loading your team timeline…</p>
          {[0, 1, 2].map(index => <Skeleton key={index} style={{ height: "var(--space-16)", borderRadius: "var(--radius-md)" }} />)}
        </div>
      ) : notTeammates ? (
        <div style={panel} data-testid="personal-feed-private">
          <p className="body-sm">Posts are only visible to teammates.</p>
        </div>
      ) : unavailable ? (
        <div style={panel} role="alert">
          <p>Your team timeline could not be loaded. A post you submitted may still have been saved.</p>
          <PulseButton variant="secondary" disabled={busy} onClick={() => void feed.refetch()}>Retry loading timeline</PulseButton>
        </div>
      ) : (
        <>
          {feed.isFetching && !feed.isFetchingNextPage && <p role="status">Refreshing your timeline…</p>}
          {items.length === 0 && !feed.isError && (
            <div style={panel} data-testid="team-feed-empty">
              <h3 className="heading-sm">Nothing here yet</h3>
              <p className="body-sm">{emptyText ?? "Workouts, team milestones and updates will appear here. Share an update above or log an activity to get started."}</p>
            </div>
          )}
          <div style={stack} data-testid="team-feed-items">
            {items.map(item => {
              const reactionNode = (
                <ReactionBar
                  identityKey={`${currentUserId}:${item.type}:${item.id}`}
                  counts={item.reactions.counts}
                  selection={item.reactions.selection}
                  location="team_feed"
                  disabled={feed.isFetching}
                  onPersist={reaction => persist(item, reaction)}
                />
              );
              if (item.type === "post") {
                return (
                  <div key={`post:${item.id}`} data-feed-key={`post:${item.id}`}>
                    {renderPost(item.post, reactionNode, { isLatestPostToday: latestTodayIds.has(item.id) })}
                  </div>
                );
              }
              const { event } = item;
              const memberEvent = event.kind === "join" || event.kind === "personal_record";
              const hasActor = memberEvent && !!event.actorId && !!item.actorName?.trim();
              const eventText = hasActor && event.kind === "join" ? "joined the team"
                : hasActor && event.kind === "personal_record" ? "set a personal record" : event.title;
              return (
                <div key={`event:${item.id}`} data-feed-key={`event:${item.id}`} style={{ ...stack, gap: "var(--space-2)" }}>
                  <TeamEventCard
                    variant={variants[event.kind] ?? "default"}
                    participant={hasActor
                      ? { name: item.actorName!, userId: event.actorId! }
                      : { name: item.teamName, teamId: event.teamId }}
                    eventText={eventText}
                    meta={[event.detail, item.teamName].filter(Boolean).join(" · ")}
                    occurredAtISO={item.occurredAt}
                    relativeTime={formatDistanceToNow(new Date(item.occurredAt), { addSuffix: true })}
                  />
                  <div style={{ paddingInline: "var(--space-4)" }}>{reactionNode}</div>
                </div>
              );
            })}
          </div>
          {feed.isError && (
            <div style={panel} role="alert">
              <p>{feed.isFetchNextPageError
                ? "Older updates could not be loaded. Your loaded timeline is still available."
                : "Your timeline could not be refreshed. These are the previously loaded updates."}</p>
              <PulseButton variant="secondary" disabled={busy} onClick={() => {
                if (writes.current || feed.isFetching) return;
                if (feed.isFetchNextPageError) void feed.fetchNextPage();
                else void feed.refetch();
              }}>{feed.isFetchNextPageError ? "Retry older updates" : "Retry refresh"}</PulseButton>
            </div>
          )}
          {feed.hasNextPage && !feed.isFetchNextPageError && (
            <PulseButton variant="secondary" disabled={busy} onClick={() => {
              if (!writes.current && !feed.isFetching) void feed.fetchNextPage();
            }} data-testid="button-show-more-feed">
              {feed.isFetchingNextPage ? "Loading older updates…" : "Load older updates"}
            </PulseButton>
          )}
        </>
      )}
    </section>
  );
}
