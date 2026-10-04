import { eq, inArray, or } from "drizzle-orm";
import { feedPosts } from "../shared/schema";
import { TIMELINE_ANNOUNCEMENT } from "../shared/timelineAnnouncement";

export function visibleFeedPosts(userIds: string[]) {
  return or(inArray(feedPosts.userId, userIds), eq(feedPosts.id, TIMELINE_ANNOUNCEMENT.postId));
}