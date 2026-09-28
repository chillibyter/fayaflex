import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { appNotifications, challengePushCampaigns, challengePushDeliveries, globalChallenges, pushTokens, users, DEFAULT_NOTIFICATION_PREFS, type NotificationPrefs } from "../shared/schema";
import { OCTOBER_CAMPAIGN, campaignWindow } from "./octoberCampaignDefinition";
import { sendCampaignNativePush, type PushPayload } from "./pushService";

export const OCTOBER_PUSH = {
  id: "october-2026-native-announcement",
  challengeId: "146c2824-b499-4d5c-bcb0-dde9a6d785db",
  title: "Join the October challenge",
  body: "Teams or individuals welcome! Invite friends to help 20 active members unlock prizes.",
  url: "/global-challenges/146c2824-b499-4d5c-bcb0-dde9a6d785db",
  scheduledAt: OCTOBER_CAMPAIGN.scheduledAt,
  expiresAt: OCTOBER_CAMPAIGN.expiresAt,
} as const;

export const octoberPushPayload: PushPayload = {
  type: "challengeAnnouncement", title: OCTOBER_PUSH.title, body: OCTOBER_PUSH.body,
  url: OCTOBER_PUSH.url, data: { challengeId: OCTOBER_PUSH.challengeId },
};

export function pushCampaignEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.NODE_ENV === "production" && env.CHALLENGE_PUSH_CAMPAIGN_ENABLED === "true";
}

export function eligibleNativeRecipient(prefs: NotificationPrefs | null | undefined, nativeTokens: number) {
  return nativeTokens > 0 && { ...DEFAULT_NOTIFICATION_PREFS, ...prefs }.challengeAnnouncement !== false;
}

export function validOctoberChallenge(challenge: { status: string; startDate: string; endDate: string } | undefined) {
  return challenge?.status === "published" && challenge.startDate === "2026-10-01" && challenge.endDate === "2026-10-14";
}

async function challengeIsValid(store: typeof db) {
  const [challenge] = await store.select({
    status: globalChallenges.status, startDate: globalChallenges.startDate, endDate: globalChallenges.endDate,
  }).from(globalChallenges).where(eq(globalChallenges.id, OCTOBER_PUSH.challengeId));
  return validOctoberChallenge(challenge);
}

export async function initializeOctoberPushCampaign(store: typeof db = db, env: NodeJS.ProcessEnv = process.env) {
  if (!pushCampaignEnabled(env)) return;
  await store.insert(challengePushCampaigns).values({
    id: OCTOBER_PUSH.id, scheduledAt: OCTOBER_PUSH.scheduledAt, expiresAt: OCTOBER_PUSH.expiresAt,
  }).onConflictDoNothing();
}

export async function cancelOctoberPushCampaign(store: typeof db = db) {
  return store.transaction(async tx => {
    await tx.insert(challengePushCampaigns).values({
      id: OCTOBER_PUSH.id, scheduledAt: OCTOBER_PUSH.scheduledAt, expiresAt: OCTOBER_PUSH.expiresAt,
      status: "cancelled",
    }).onConflictDoNothing();
    const [campaign] = await tx.select().from(challengePushCampaigns).where(eq(challengePushCampaigns.id, OCTOBER_PUSH.id)).for("update");
    if (campaign.status === "completed" || campaign.status === "expired") return campaign.status;
    await tx.update(challengePushCampaigns).set({ status: "cancelled" }).where(eq(challengePushCampaigns.id, campaign.id));
    await tx.update(challengePushDeliveries).set({ status: "suppressed", finishedAt: new Date() })
      .where(and(eq(challengePushDeliveries.campaignId, campaign.id), eq(challengePushDeliveries.status, "pending")));
    return "cancelled";
  });
}

type Delivery = typeof challengePushDeliveries.$inferSelect;

export async function claimOctoberPush(now = new Date(), store: typeof db = db, env: NodeJS.ProcessEnv = process.env): Promise<Delivery | null> {
  if (!pushCampaignEnabled(env)) return null;
  return store.transaction(async tx => {
    const [campaign] = await tx.select().from(challengePushCampaigns).where(eq(challengePushCampaigns.id, OCTOBER_PUSH.id)).for("update");
    if (!campaign) return null;
    await tx.update(challengePushDeliveries).set({ status: "uncertain", finishedAt: now })
      .where(and(eq(challengePushDeliveries.campaignId, campaign.id), inArray(challengePushDeliveries.status, ["sending", "attempting"]),
        sql`${challengePushDeliveries.claimedAt} < ${new Date(now.getTime() - 120_000)}`));
    if (["cancelled", "expired", "completed"].includes(campaign.status)) return null;
    const window = campaignWindow(now, campaign.scheduledAt, campaign.expiresAt);
    if (window === "expired") {
      await tx.update(challengePushCampaigns).set({ status: "expired" }).where(eq(challengePushCampaigns.id, campaign.id));
      await tx.update(challengePushDeliveries).set({ status: "suppressed", finishedAt: now })
        .where(and(eq(challengePushDeliveries.campaignId, campaign.id), eq(challengePushDeliveries.status, "pending")));
      return null;
    }
    if (window === "waiting") return null;
    if (!await challengeIsValid(tx as unknown as typeof db)) {
      await tx.update(challengePushCampaigns).set({ lastError: "CHALLENGE_NOT_PUBLISHED_OR_DATES_MISMATCH" })
        .where(eq(challengePushCampaigns.id, campaign.id));
      return null;
    }
    if (!campaign.snapshotAt) {
      await tx.execute(sql`
        INSERT INTO challenge_push_deliveries (campaign_id, user_id)
        SELECT ${campaign.id}, u.id FROM users u
        WHERE (u.notification_prefs->>'challengeAnnouncement') IS DISTINCT FROM 'false'
          AND EXISTS (SELECT 1 FROM push_tokens p WHERE p.user_id = u.id AND p.platform IN ('ios', 'android'))
        ON CONFLICT (campaign_id, user_id) DO NOTHING
      `);
      await tx.update(challengePushCampaigns).set({ snapshotAt: now, status: "sending", lastError: null })
        .where(eq(challengePushCampaigns.id, campaign.id));
    }
    const [candidate] = await tx.select().from(challengePushDeliveries)
      .where(and(eq(challengePushDeliveries.campaignId, campaign.id), eq(challengePushDeliveries.status, "pending")))
      .orderBy(challengePushDeliveries.id).limit(1);
    if (!candidate) {
      const [inFlight] = await tx.select({ id: challengePushDeliveries.id }).from(challengePushDeliveries)
        .where(and(eq(challengePushDeliveries.campaignId, campaign.id), inArray(challengePushDeliveries.status, ["sending", "attempting"]))).limit(1);
      if (!inFlight) await tx.update(challengePushCampaigns).set({ status: "completed" }).where(eq(challengePushCampaigns.id, campaign.id));
      return null;
    }
    const [delivery] = await tx.update(challengePushDeliveries).set({ status: "sending", claimedAt: now })
      .where(and(eq(challengePushDeliveries.id, candidate.id), eq(challengePushDeliveries.status, "pending"))).returning();
    return delivery ?? null;
  });
}

export async function sendClaimedOctoberPush(
  delivery: Delivery,
  sender: typeof sendCampaignNativePush = sendCampaignNativePush,
  store: typeof db = db,
  env: NodeJS.ProcessEnv = process.env,
  now: () => Date = () => new Date(),
) {
  // Commit the inbox item before invoking an external provider. A crash or
  // ambiguous response cannot create a duplicate inbox item or a retry.
  const tokens = await store.transaction(async tx => {
    const [campaign] = await tx.select().from(challengePushCampaigns)
      .where(eq(challengePushCampaigns.id, delivery.campaignId)).for("update");
    const [account] = await tx.select({ id: users.id, notificationPrefs: users.notificationPrefs })
      .from(users).where(eq(users.id, delivery.userId));
    const devices = await tx.select().from(pushTokens)
      .where(and(eq(pushTokens.userId, delivery.userId), inArray(pushTokens.platform, ["ios", "android"])));
    const [current] = await tx.select({ status: challengePushDeliveries.status }).from(challengePushDeliveries)
      .where(eq(challengePushDeliveries.id, delivery.id));
    if (!campaign || campaign.status !== "sending" ||
        campaignWindow(now(), campaign.scheduledAt, campaign.expiresAt) !== "due" ||
        !pushCampaignEnabled(env) || !await challengeIsValid(tx as unknown as typeof db) || current?.status !== "sending" ||
        !account || !eligibleNativeRecipient(account.notificationPrefs as NotificationPrefs | null, devices.length)) {
      await tx.update(challengePushDeliveries).set({ status: "suppressed", finishedAt: now() })
        .where(and(eq(challengePushDeliveries.id, delivery.id), eq(challengePushDeliveries.status, "sending")));
      return null;
    }
    await tx.insert(appNotifications).values({
      userId: delivery.userId, type: octoberPushPayload.type, title: octoberPushPayload.title,
      body: octoberPushPayload.body, link: octoberPushPayload.url, data: octoberPushPayload.data,
    });
    await tx.update(challengePushDeliveries).set({ status: "attempting" })
      .where(and(eq(challengePushDeliveries.id, delivery.id), eq(challengePushDeliveries.status, "sending")));
    return devices;
  });
  if (!tokens) return;
  const [latestCampaign] = await store.select({ status: challengePushCampaigns.status, scheduledAt: challengePushCampaigns.scheduledAt, expiresAt: challengePushCampaigns.expiresAt })
    .from(challengePushCampaigns).where(eq(challengePushCampaigns.id, delivery.campaignId));
  const [latestUser] = await store.select({ notificationPrefs: users.notificationPrefs }).from(users).where(eq(users.id, delivery.userId));
  const currentDevices = await store.select().from(pushTokens)
    .where(and(eq(pushTokens.userId, delivery.userId), inArray(pushTokens.platform, ["ios", "android"])));
  const currentIds = new Set(tokens.map(token => token.id));
  const activeDevices = currentDevices.filter(device => currentIds.has(device.id));
  const [latestDelivery] = await store.select({ status: challengePushDeliveries.status })
    .from(challengePushDeliveries).where(eq(challengePushDeliveries.id, delivery.id));
  if (!pushCampaignEnabled(env) || !latestCampaign || latestCampaign.status !== "sending" ||
      campaignWindow(now(), latestCampaign.scheduledAt, latestCampaign.expiresAt) !== "due" || latestDelivery?.status !== "attempting" ||
      !latestUser || !eligibleNativeRecipient(latestUser.notificationPrefs as NotificationPrefs | null, activeDevices.length) ||
      !await challengeIsValid(store)) {
    await store.update(challengePushDeliveries).set({ status: "suppressed", finishedAt: now() })
      .where(and(eq(challengePushDeliveries.id, delivery.id), eq(challengePushDeliveries.status, "attempting")));
    return;
  }
  // Never automatically reclaim a sending attempt: a provider may have
  // accepted the notification immediately before throwing or process death.
  try {
    await sender(activeDevices, octoberPushPayload);
    await store.update(challengePushDeliveries).set({ status: "sent", finishedAt: now() })
      .where(and(eq(challengePushDeliveries.id, delivery.id), eq(challengePushDeliveries.status, "attempting")));
  } catch {
    await store.update(challengePushDeliveries).set({ status: "uncertain", finishedAt: now() })
      .where(and(eq(challengePushDeliveries.id, delivery.id), eq(challengePushDeliveries.status, "attempting")));
    console.error("[October push] Provider result uncertain; not retrying");
  }
}

let running = false;
export async function pollOctoberPushCampaign() {
  if (!pushCampaignEnabled() || running) return;
  running = true;
  try {
    await initializeOctoberPushCampaign();
    for (let i = 0; i < 5; i++) {
      const delivery = await claimOctoberPush();
      if (!delivery) break;
      await sendClaimedOctoberPush(delivery);
    }
  } catch {
    console.error("[October push] Poll failed (no recipients logged)");
    try {
      await db.update(challengePushCampaigns).set({ lastError: "CAMPAIGN_POLL_ERROR" }).where(eq(challengePushCampaigns.id, OCTOBER_PUSH.id));
    } catch { console.error("[October push] Could not persist poll error"); }
  } finally { running = false; }
}

export function startOctoberPushCampaignScheduler() {
  if (!pushCampaignEnabled()) return;
  void pollOctoberPushCampaign();
  const timer = setInterval(() => void pollOctoberPushCampaign(), 60_000);
  timer.unref();
}