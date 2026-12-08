import { Link } from "wouter";
import TeamFeed from "@/components/TeamFeed";
import { FeedCard } from "@/pages/ForYou";

interface PersonalFeedProps {
  currentUserId: string;
  /** Whose posts to show. The server only allows yourself or a current teammate. */
  authorId: string;
  title: string;
  emptyText: string;
  /** Link to the full list, e.g. the Mine tab of the feed. */
  seeAllHref?: string;
}

/** A member's own posts, newest first, using the same cards as the main feed. */
export default function PersonalFeed({ currentUserId, authorId, title, emptyText, seeAllHref }: PersonalFeedProps) {
  return (
    <TeamFeed
      currentUserId={currentUserId}
      authorId={authorId}
      title={title}
      emptyText={emptyText}
      pageSize={5}
      headerAction={seeAllHref ? (
        <Link href={seeAllHref} className="text-sm font-semibold text-primary" data-testid="link-personal-feed-see-all">
          See all
        </Link>
      ) : undefined}
      renderPost={(post, reactions) => (
        <FeedCard post={post} currentUserId={currentUserId} reactions={reactions} />
      )}
    />
  );
}
