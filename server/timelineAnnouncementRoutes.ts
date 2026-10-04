import type { Express } from "express";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { isAuthenticated } from "./auth";
import { feedPosts, users } from "../shared/schema";
import { TIMELINE_ANNOUNCEMENT } from "../shared/timelineAnnouncement";
import { timelineAnnouncementHandler, type AnnouncementStore } from "./timelineAnnouncement";

const store: AnnouncementStore = {
  async getUser(id) {
    const [user] = await db.select({ id: users.id, isPlatformOwner: users.isPlatformOwner })
      .from(users).where(eq(users.id, id));
    return user;
  },
  async getPost() {
    const [post] = await db.select({ id: feedPosts.id, createdAt: feedPosts.createdAt })
      .from(feedPosts).where(eq(feedPosts.id, TIMELINE_ANNOUNCEMENT.postId));
    return post;
  },
  async insertOnce(userId, content, imageUrl) {
    await db.insert(feedPosts).values({ id: TIMELINE_ANNOUNCEMENT.postId, userId, content, imageUrl })
      .onConflictDoNothing({ target: feedPosts.id });
    const post = await store.getPost();
    if (!post) throw new Error("Announcement could not be confirmed. Refresh its status before retrying.");
    return post;
  },
};

export function registerTimelineAnnouncementRoutes(app: Express) {
  app.get("/api/feed/announcements/prize-reminder", isAuthenticated, timelineAnnouncementHandler(store));
  app.post("/api/feed/announcements/prize-reminder", isAuthenticated, timelineAnnouncementHandler(store, true));
}