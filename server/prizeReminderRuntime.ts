import { db } from "./db";
import { standings } from "./globalChallengeRoutes";
import { campaignNativePushReady, sendCampaignNativePushDetailed } from "./pushService";
import { DECEMBER_JOIN_DEFINITION, PRIZE_REMINDER_DEFINITION, PrizeReminderService, type ReminderDefinition } from "./prizeReminderCampaign";
import { prizeReminderRepository } from "./prizeReminderStore";

const provider = { ready: campaignNativePushReady, send: sendCampaignNativePushDetailed };
const service = (def: ReminderDefinition) =>
  new PrizeReminderService(prizeReminderRepository(db, standings, def), provider, process.env, () => new Date(), def);

export const prizeReminderService = service(PRIZE_REMINDER_DEFINITION);
export const decemberJoinPushService = service(DECEMBER_JOIN_DEFINITION);
