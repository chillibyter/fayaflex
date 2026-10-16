import type { Request, Response, NextFunction } from "express";
import { ChallengeError, isConfiguredPlatformOwner, requirePlatformOwner } from "./globalChallengeLogic";
import { validReminderSendOrigin } from "./prizeReminderRoutes";
import { PRIZE_REMINDER } from "./prizeReminderCampaign";
import { TIMELINE_ANNOUNCEMENT } from "../shared/timelineAnnouncement";

export const announcementCaption = `${PRIZE_REMINDER.title}\n\n${PRIZE_REMINDER.body}`;
type AnnouncementPost = { id: string; createdAt: Date };
export type AnnouncementStore = {
  getUser(id: string): Promise<{ id: string; isPlatformOwner: boolean | null } | undefined>;
  getPost(): Promise<AnnouncementPost | undefined>;
  // Must use the reserved primary key and ON CONFLICT DO NOTHING.
  insertOnce(userId: string, content: string, imageUrl: string): Promise<AnnouncementPost>;
};

export function timelineAnnouncementHandler(
  store: AnnouncementStore,
  publish = false,
  config: { imagePath: string; confirmation: string; caption: string } = {
    ...TIMELINE_ANNOUNCEMENT, caption: announcementCaption,
  },
) {
  return async (req: Request, res: Response, next: NextFunction) => {
    res.set("Cache-Control", "no-store");
    try {
      const user = req.user?.id ? await store.getUser(req.user.id) : undefined;
      if (!user) throw new ChallengeError(401, "Authentication required");
      requirePlatformOwner(user.isPlatformOwner === true || isConfiguredPlatformOwner(user.id));
      if (publish) {
        if (!req.is("application/json")) throw new ChallengeError(415, "Confirmation must be application/json");
        if (!validReminderSendOrigin(req)) throw new ChallengeError(403, "Confirm this announcement on the FayaFlex website");
        if (req.body?.confirmation !== config.confirmation) {
          throw new ChallengeError(400, "Confirm posting this banner and caption to everyone's timeline");
        }
      }
      let post = await store.getPost();
      if (publish && !post) {
        // Same-origin was checked above. Absolute image URLs also work for
        // native clients consuming the existing feed API.
        const imageUrl = new URL(config.imagePath, `${req.protocol}://${req.get("Host")}`).href;
        post = await store.insertOnce(user.id, config.caption, imageUrl);
      }
      res.json({
        posted: !!post, postId: post?.id ?? null, postedAt: post?.createdAt ?? null,
        caption: config.caption, imageUrl: config.imagePath,
      });
    } catch (error) {
      if (error instanceof ChallengeError) { res.status(error.status).json({ message: error.message }); return; }
      next(error);
    }
  };
}