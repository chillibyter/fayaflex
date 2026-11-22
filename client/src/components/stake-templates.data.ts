/** Local suggestions only: never fetched, persisted or submitted as template IDs. */
export const STAKE_TEMPLATES = [
  { id: "bragging", title: "Bragging rights week", stakeAmount: "Winner owns the bragging rights", notes: "Celebrate the highest active-calorie total. Keep the banter kind.", durationDays: 7 },
  { id: "playlist", title: "Pick the playlist", stakeAmount: "Winner picks the next team playlist", notes: "Highest active-calorie total gets the music vote. Keep it team-friendly.", durationDays: 7 },
  { id: "shoutout", title: "Weekend shout-out", stakeAmount: "A team-chat shout-out for the winner", notes: "Celebrate the highest active-calorie total with a personal shout-out.", durationDays: 3 },
  { id: "route", title: "Choose our next route", stakeAmount: "Winner chooses the next group route", notes: "Highest active-calorie total gets first pick. Agree on an accessible route together.", durationDays: 14 },
  { id: "captain", title: "Captain for a day", stakeAmount: "Winner is honorary team captain for a day", notes: "Highest active-calorie total earns the honorary title, not extra admin permissions.", durationDays: 7 },
  { id: "recap", title: "Two-week team spotlight", stakeAmount: "Winner gets the headline in our team recap", notes: "Feature the highest active-calorie total in a team-written recap. Ask before sharing photos.", durationDays: 14 },
  { id: "cheer", title: "The cheer squad challenge", stakeAmount: "Teammates write the winner a victory cheer", notes: "Highest active-calorie total wins a short, friendly cheer in team chat. No public posting required.", durationDays: 5 },
] as const;
export type StakeTemplate = typeof STAKE_TEMPLATES[number];
