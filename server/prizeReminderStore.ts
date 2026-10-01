import { and, eq, inArray } from "drizzle-orm";
import type { db } from "./db";
import { appNotifications, challengePushCampaigns, challengePushDeliveries, globalChallenges, pushTokens, users } from "../shared/schema";
import type { standings } from "./globalChallengeRoutes";
import {
  PRIZE_REMINDER, prizeReminderPayload,
  type ReminderRepository, type ReminderSession, type ReminderCampaignRow, type ReminderDeliveryStatus, type ReminderAudienceRow,
} from "./prizeReminderCampaign";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Store = Tx | typeof db;

function session(store: Store, loadStandings: typeof standings): ReminderSession {
  return {
    async owner(id) {
      const [owner] = await store.select({ id: users.id, isPlatformOwner: users.isPlatformOwner })
        .from(users).where(eq(users.id, id));
      return owner;
    },
    async campaign(lock = false) {
      const query = store.select().from(challengePushCampaigns).where(eq(challengePushCampaigns.id, PRIZE_REMINDER.id));
      const [campaign] = await (lock ? query.for("update") : query);
      return campaign;
    },
    async challenge(now) {
      const [challenge] = await store.select().from(globalChallenges)
        .where(eq(globalChallenges.id, PRIZE_REMINDER.challengeId)).for("share");
      if (!challenge || challenge.status !== "published") return { challenge };
      const { prizeEligibility: eligibility } = await loadStandings(store as Tx, challenge, now);
      return { challenge, eligibility };
    },
    async audience(userId) {
      const rows = await store.select({
        id: pushTokens.id, userId: pushTokens.userId, token: pushTokens.token, platform: pushTokens.platform,
        webSubscription: pushTokens.webSubscription, notificationPrefs: users.notificationPrefs,
      }).from(pushTokens).innerJoin(users, eq(users.id, pushTokens.userId))
        .where(and(inArray(pushTokens.platform, ["ios", "android"]), userId ? eq(users.id, userId) : undefined))
        .orderBy(pushTokens.id);
      return rows.map(row => ({ ...row, notificationPrefs: row.notificationPrefs as ReminderAudienceRow["notificationPrefs"] }));
    },
    async deliveries() {
      return store.select().from(challengePushDeliveries)
        .where(eq(challengePushDeliveries.campaignId, PRIZE_REMINDER.id)).orderBy(challengePushDeliveries.id);
    },
    async create(campaign: ReminderCampaignRow, userIds: string[]) {
      const [created] = await store.insert(challengePushCampaigns).values(campaign).onConflictDoNothing().returning();
      if (!created) {
        // A competing approval won the unique key. Wait for it to commit; never
        // insert targets from the losing request's possibly different audience.
        await store.select().from(challengePushCampaigns)
          .where(eq(challengePushCampaigns.id, PRIZE_REMINDER.id)).for("update");
        return false;
      }
      await store.insert(challengePushDeliveries).values(userIds.map(userId => ({ campaignId: campaign.id, userId })));
      return true;
    },
    async updateDelivery(id: string, from: string, status: ReminderDeliveryStatus, now: Date) {
      const [changed] = await store.update(challengePushDeliveries).set({
        status, ...(status === "attempting" ? { claimedAt: now } : { finishedAt: now }),
      }).where(and(eq(challengePushDeliveries.id, id), eq(challengePushDeliveries.campaignId, PRIZE_REMINDER.id),
        eq(challengePushDeliveries.status, from))).returning({ id: challengePushDeliveries.id });
      return Boolean(changed);
    },
    async updateCampaign(status) {
      await store.update(challengePushCampaigns).set({ status }).where(eq(challengePushCampaigns.id, PRIZE_REMINDER.id));
    },
    async inbox(userId) {
      await store.insert(appNotifications).values({
        userId, type: prizeReminderPayload.type, title: prizeReminderPayload.title,
        body: prizeReminderPayload.body, link: prizeReminderPayload.url, data: prizeReminderPayload.data,
      });
    },
  };
}

export function prizeReminderRepository(store: typeof db, loadStandings: typeof standings): ReminderRepository {
  return { ...session(store, loadStandings), transaction: fn => store.transaction(tx => fn(session(tx, loadStandings))) };
}