import type { Express } from "express";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { feedPosts, users } from "../shared/schema";
import { MONDAY_FRIEND, TIMELINE_ANNOUNCEMENT, OCTOBER_WINNERS_ANNOUNCEMENT, octoberWinnersCaption, SUMMER_CHALLENGE_ANNOUNCEMENT, summerChallengeCaption } from "../shared/timelineAnnouncement";
import { announcementCaption, timelineAnnouncementHandler, type AnnouncementStore } from "./timelineAnnouncement";

function createStore(postId: string): AnnouncementStore {
const store: AnnouncementStore = {
  async getUser(id) {
    const [user] = await db.select({ id: users.id, isPlatformOwner: users.isPlatformOwner })
      .from(users).where(eq(users.id, id));
    return user;
  },
  async getPost() {
    const [post] = await db.select({ id: feedPosts.id, createdAt: feedPosts.createdAt })
      .from(feedPosts).where(eq(feedPosts.id, postId));
    return post;
  },
  async insertOnce(userId, content, imageUrl) {
    await db.insert(feedPosts).values({ id: postId, userId, content, imageUrl })
      .onConflictDoNothing({ target: feedPosts.id });
    const post = await store.getPost();
    if (!post) throw new Error("Announcement could not be confirmed. Refresh its status before retrying.");
    return post;
  },
};
return store;
}

export function registerTimelineAnnouncementRoutes(app: Express) {
  for (const config of [
    MONDAY_FRIEND,
    { ...TIMELINE_ANNOUNCEMENT, slug: "prize-reminder", caption: announcementCaption },
    { ...OCTOBER_WINNERS_ANNOUNCEMENT, slug: "october-winners", caption: octoberWinnersCaption },
    { ...SUMMER_CHALLENGE_ANNOUNCEMENT, slug: "summer-challenge", caption: summerChallengeCaption },
  ]) {
    const store = createStore(config.postId);
    const path = `/api/feed/announcements/${config.slug}`;
    app.get(path, isAuthenticated, timelineAnnouncementHandler(store, false, config));
    app.post(path, isAuthenticated, timelineAnnouncementHandler(store, true, config));
  }
}