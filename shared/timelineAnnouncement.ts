// Reserved for this single, owner-confirmed announcement, not a general
// visibility override for the owner's other posts.
export const TIMELINE_ANNOUNCEMENT = {
  postId: "faya-october-2026-prize-reminder",
  imagePath: "/october-instagram-announcement.png",
  confirmation: "POST_OFFICIAL_FAYAFLEX_PRIZE_REMINDER_TO_ALL_TIMELINES",
} as const;

export const OCTOBER_WINNERS_ANNOUNCEMENT = {
  postId: "faya-october-2026-winners",
  imagePath: "/october-2026-winners.jpg",
  confirmation: "POST_OFFICIAL_FAYAFLEX_OCTOBER_WINNERS_TO_ALL_TIMELINES",
} as const;

export const octoberWinnersCaption = "October Challenge: Meet your champions!\n\nIndividual winner: Johann Pretorius\nWinning team: Jenni Case gets fit\n\nCongratulations to our winners, and thank you to everyone who took part!";

export const SUMMER_CHALLENGE_ANNOUNCEMENT = {
  postId: "faya-summer-2026-challenge",
  // Video attachment: the feed renders .mp4 attachments as a video player.
  imagePath: "/summer-challenge.mp4",
  posterPath: "/summer-challenge-poster.jpg",
  confirmation: "POST_OFFICIAL_FAYAFLEX_SUMMER_CHALLENGE_TO_ALL_TIMELINES",
} as const;

export const summerChallengeCaption = "The FayaFlex Summer Challenge is here!\n\n15 December 2026 to 2 January 2027\nTop individual wins R1,000. Winning team wins R2,000.\n\nEnter before 15 December: open Challenges and tap the Summer Challenge. Join as an individual or with your team. Let's finish the year strong!";

export const MONDAY_FRIEND = {
  postId: "faya-monday-friend-2026-12",
  slug: "monday-friend",
  imagePath: "/monday-friend.jpg",
  confirmation: "POST_OFFICIAL_MONDAY_FRIEND_TO_ALL_TIMELINES",
  caption: `Who is the friend who gets you moving when you would rather stay in bed?
Tag your Monday friend.
#FayaFlex #MondayFriend`,
} as const;

export const officialAnnouncementIds: string[] = [
  MONDAY_FRIEND.postId,
  TIMELINE_ANNOUNCEMENT.postId,
  OCTOBER_WINNERS_ANNOUNCEMENT.postId,
  SUMMER_CHALLENGE_ANNOUNCEMENT.postId,
];

/** Posters for known video attachments, so the feed shows a still before playing. */
const VIDEO_POSTERS: Record<string, string> = {
  [SUMMER_CHALLENGE_ANNOUNCEMENT.imagePath]: SUMMER_CHALLENGE_ANNOUNCEMENT.posterPath,
};
export function isVideoAttachment(url: string | null | undefined): boolean {
  return !!url && /\.(mp4|mov|webm)(\?|#|$)/i.test(url);
}
export function videoPoster(url: string): string | undefined {
  try {
    return VIDEO_POSTERS[new URL(url, "https://fayaflex.com").pathname];
  } catch {
    return undefined;
  }
}