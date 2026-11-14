import cron from "node-cron";
import { storage } from "./storage";
import { sendPushToUser } from "./pushService";
import { sastToday } from "./globalChallengeLogic";
import { startTeamEngagementPush } from "./teamEngagementPush";

const REMINDER_MESSAGES = [
  { title: "Don't break your streak!", body: "You haven't logged any activity today. A quick walk counts!" },
  { title: "Your team is counting on you", body: "Log today's calories and steps to keep climbing the leaderboard." },
  { title: "Time to move", body: "It's still today — get a workout in and crush your goals!" },
  { title: "Quick check-in", body: "Just 10 minutes of activity is enough to log today. Let's go!" },
];

function pickMessage() {
  return REMINDER_MESSAGES[Math.floor(Math.random() * REMINDER_MESSAGES.length)];
}

function todayDateString(): string {
  // South African day boundary, shared with the challenge calendar.
  return sastToday();
}

export function startPushCron() {
  if (process.env.NODE_ENV !== "production") return;
  startTeamEngagementPush();
  // Daily reminder at 18:00 SAST, sharing cadence with team/challenge alerts.
  cron.schedule("0 18 * * *", async () => {
    try {
      console.log("[PushCron] Running daily activity reminder...");
      const today = todayDateString();
      const users = await storage.getUsersWithoutActivityOn(today);
      console.log(`[PushCron] Found ${users.length} users with no activity today`);
      let sent = 0;
      for (const u of users) {
        const msg = pickMessage();
        await sendPushToUser(u.id, {
          type: "dailyReminder",
          title: msg.title,
          body: msg.body,
          url: "/track",
        });
        sent++;
      }
      console.log(`[PushCron] Daily reminder dispatched to ${sent} users`);
    } catch (e: any) {
      console.error("[PushCron] Daily reminder failed:", e.message);
    }
  }, { timezone: "Africa/Johannesburg" });

  console.log("[PushCron] Scheduled daily reminder at 18:00 SAST with engagement limits");
}
