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

export const officialAnnouncementIds: string[] = [
  TIMELINE_ANNOUNCEMENT.postId,
  OCTOBER_WINNERS_ANNOUNCEMENT.postId,
];