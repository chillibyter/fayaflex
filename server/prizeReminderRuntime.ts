import { db } from "./db";
import { standings } from "./globalChallengeRoutes";
import { campaignNativePushReady, sendCampaignNativePushDetailed } from "./pushService";
import { PrizeReminderService } from "./prizeReminderCampaign";
import { prizeReminderRepository } from "./prizeReminderStore";

export const prizeReminderService = new PrizeReminderService(prizeReminderRepository(db, standings), {
  ready: campaignNativePushReady, send: sendCampaignNativePushDetailed,
});