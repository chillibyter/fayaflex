import type { TeamCardProps } from "./TeamCard";

// Client schema limit; preview fixture only, no backend or user records.
export const MAX_TEAM_MEMBERS = 20;

// Fictional sample teams shared by the Current preview and future variants.
export const sampleTeams: TeamCardProps[] = [
  {
    teamId: "sample-summit",
    name: "Summit Striders",
    memberCount: 8,
    totalCalories: 186420,
    totalSteps: 1248630,
    totalWorkouts: 74,
    rank: 1,
    memberAvatars: [
      { id: "sam", firstName: "Sam", avatarId: "runner" },
      { id: "mia", firstName: "Mia", avatarId: "yoga" },
      { id: "leo", firstName: "Leo", avatarId: "weightlifter" },
      { id: "ava", firstName: "Ava", avatarId: "cyclist" },
    ],
    lastMessage: {
      id: "summit-message",
      content: "Morning miles done! Who's joining tomorrow?",
      userFirstName: "Mia",
      createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    },
  },
  {
    teamId: "sample-pulse",
    name: "The Pulse Collective",
    memberCount: 5,
    totalCalories: 92380,
    totalSteps: 678940,
    totalWorkouts: 42,
    rank: 2,
    memberAvatars: [
      { id: "noah", firstName: "Noah", avatarId: "basketball" },
      { id: "ivy", firstName: "Ivy", avatarId: "swimmer" },
      { id: "jules", firstName: "Jules", avatarId: "tennis" },
      { id: "kai", firstName: "Kai", avatarId: "soccer" },
    ],
    lastMessage: {
      id: "pulse-message",
      content: "Another great team workout today!",
      userFirstName: "Kai",
      createdAt: new Date(Date.now() - 18 * 60 * 60 * 1000).toISOString(),
    },
  },
];