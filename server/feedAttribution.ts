import { officialAnnouncementIds } from "../shared/timelineAnnouncement";

export const officialAnnouncementAuthor = {
  id: "fayaflex-official",
  username: "FayaFlex",
  firstName: "FayaFlex",
  lastName: null,
  profileImageUrl: "/fayaflex-logo.png",
  avatarId: null,
  team: null,
};

// The stored userId records who approved the announcement. Never expose that
// person's identity as the publisher of this specific official post.
export function feedAttribution<T>(post: { id: string; userId: string }, author: T, viewerId: string) {
  const official = officialAnnouncementIds.includes(post.id);
  return {
    userId: official ? officialAnnouncementAuthor.id : post.userId,
    user: official ? officialAnnouncementAuthor : author,
    isOfficial: official,
    canDelete: post.userId === viewerId,
  };
}