import { inArray, or } from "drizzle-orm";
import { feedPosts } from "../shared/schema";
import { officialAnnouncementIds } from "../shared/timelineAnnouncement";

export function visibleFeedPosts(userIds: string[]) {
  return or(inArray(feedPosts.userId, userIds), inArray(feedPosts.id, officialAnnouncementIds));
}