import { createHash } from "node:crypto";
import { z } from "zod";
import { ChallengeError, endCutoff, isConfiguredPlatformOwner, requirePlatformOwner, startInstant } from "./globalChallengeLogic";
import { challengeEntryCutoff, challengeJoinCutoff, registrationCutoffDate, type PrizeEligibility } from "../shared/globalChallenge";
import { DECEMBER_CHALLENGE_ID, isDecemberChallenge } from "../shared/decemberChallenge";
import type { NativeCampaignToken, NativePushResult } from "./campaignPushSender";
import type { PushPayload } from "./pushService";

export const PRIZE_REMINDER = {
  id: "october-2026-native-prize-reminder-v1",
  challengeId: "146c2824-b499-4d5c-bcb0-dde9a6d785db",
  title: "Keep your watch charged. Keep moving!",
  body: "Keep your smartwatch charged and log or sync your calories daily in FayaFlex to stay in the running for the prize. Invite your friends to join and record qualifying activity—20 qualifying participants are needed to unlock the prize!",
  confirmation: "SEND_PRIZE_REMINDER",
} as const;

/**
 * One owner-confirmed, one-time phone push. Each definition has its own
 * campaign ledger row (by id), audience rules and send window.
 */
export interface ReminderDefinition {
  id: string; challengeId: string; title: string; body: string; confirmation: string; anchor?: string;
  /** Skip people who have already entered the challenge (checked again before each send). */
  excludeEntrants: boolean;
  block(challenge: ReminderChallenge | undefined, eligibility: PrizeEligibility | undefined, now: Date): string | null;
  /** The approval window never extends past this moment. */
  closesAt(challenge: ReminderChallenge): Date;
}
export function reminderPayload(def: Pick<ReminderDefinition, "id" | "challengeId" | "title" | "body"> & { anchor?: string }): PushPayload {
  return {
    type: "challengeAnnouncement", title: def.title, body: def.body,
    url: `/global-challenges/${def.challengeId}${def.anchor ? `#${def.anchor}` : ""}`,
    data: { challengeId: def.challengeId, campaignId: def.id },
  };
}
export const prizeReminderPayload: PushPayload = reminderPayload(PRIZE_REMINDER);
export const REMINDER_ATTEMPT_STALE_MS = 120_000;
export type ReminderDeliveryStatus = "pending" | "attempting" | "sent" | "failed" | "skipped" | "uncertain";
// Counts are USER-level ledger outcomes, not counts of devices or deliveries
// confirmed by the OS. "sent" means every remaining active device was accepted
// by its provider; "failed" includes any definitive device rejection, even if
// another device for that account was accepted. Neither outcome is retryable.
export type ReminderCounts = Record<ReminderDeliveryStatus, number>;
export interface ReminderSummary {
  campaignId: string; title: string; body: string; eligibleUsers: number; eligibleDevices: number;
  status: string; counts: ReminderCounts; canSend: boolean;
  canResumePending: boolean; approvalExpiresAt: string | null; blockedReason: string | null;
}
export type ReminderOwner = { id: string; isPlatformOwner: boolean } | undefined;
export type ReminderAudienceRow = NativeCampaignToken & { userId: string; notificationPrefs: { challengeAnnouncement?: boolean } | null };
export type ReminderChallenge = {
  id: string; status: string; startDate: string; endDate: string; timezone: string;
  teamPrizeCents: number; individualPrizeCents: number; finalizedAt: Date | null;
};
const targetSchema = z.object({
  userId: z.string().min(1), devices: z.array(z.object({
    id: z.string().min(1), fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  })).min(1),
});
const manifestSchema = z.object({
  kind: z.literal("owner-approved-prize-reminder"), version: z.literal(1),
  approvedBy: z.string().min(1), approvedAt: z.string().datetime(),
  targets: z.array(targetSchema).min(1),
});
export type ReminderManifest = z.infer<typeof manifestSchema>;
export type ReminderCampaignRow = {
  id: string; scheduledAt: Date; expiresAt: Date; snapshotAt: Date | null; status: string; lastError: string | null;
};
export type ReminderDelivery = {
  id: string; campaignId: string; userId: string; status: string; claimedAt: Date | null; finishedAt: Date | null;
};
export interface ReminderSession {
  owner(id: string): Promise<ReminderOwner>;
  // Transactions must acquire a row lock here. The campaign serializes every
  // snapshot, claim, stale-attempt transition and terminal outcome.
  campaign(lock?: boolean): Promise<ReminderCampaignRow | undefined>;
  challenge(now: Date): Promise<{ challenge?: ReminderChallenge; eligibility?: PrizeEligibility }>;
  audience(userId?: string): Promise<ReminderAudienceRow[]>;
  deliveries(): Promise<ReminderDelivery[]>;
  create(campaign: ReminderCampaignRow, userIds: string[]): Promise<boolean>;
  updateDelivery(id: string, from: string, to: ReminderDeliveryStatus, now: Date): Promise<boolean>;
  updateCampaign(status: string): Promise<void>;
  inbox(userId: string): Promise<void>;
}
export interface ReminderRepository extends ReminderSession {
  transaction<T>(fn: (tx: ReminderSession) => Promise<T>): Promise<T>;
}
export interface ReminderProvider {
  ready(token: NativeCampaignToken): boolean;
  send(tokens: NativeCampaignToken[], payload: PushPayload): Promise<NativePushResult[]>;
}

export function reminderFingerprint(token: NativeCampaignToken) {
  const gateway = token.platform === "ios" && /^[a-f0-9]{64}$/i.test(token.token) ? "apns" : "fcm";
  const endpoint = gateway === "apns" ? token.token.toLowerCase() : token.token;
  return createHash("sha256").update(`${gateway}\0${endpoint}`).digest("hex");
}
export function eligibleReminderAudience(rows: ReminderAudienceRow[]) {
  const seen = new Set<string>();
  return rows.filter(row => {
    if (!["ios", "android"].includes(row.platform) || !row.token || row.notificationPrefs?.challengeAnnouncement === false) return false;
    // Tokens may be registered against multiple accounts. A physical provider
    // endpoint must not receive this same announcement twice.
    const key = reminderFingerprint(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function reminderChallengeBlock(
  challenge: ReminderChallenge | undefined, eligibility: PrizeEligibility | undefined, now: Date,
): string | null {
  if (!challenge || challenge.id !== PRIZE_REMINDER.challengeId || challenge.status !== "published" ||
      challenge.startDate !== "2026-10-01" || challenge.endDate !== "2026-10-14" ||
      challenge.timezone !== "Africa/Johannesburg" || challenge.finalizedAt ||
      challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0 ||
      !registrationCutoffDate(challenge)) return "challenge_unavailable";
  if (now < startInstant(challenge.startDate) || now >= endCutoff(challenge.endDate)) return "challenge_not_active";
  // The exact approved copy invites new entrants. Never send it after entries
  // close, even though the activity window remains open for another week.
  if (now >= challengeEntryCutoff(challenge)) return "entries_closed";
  if (!eligibility || eligibility.requiredMembers !== 20) return "prize_condition_unverified";
  if (eligibility.eligible || eligibility.qualifyingMembers >= 20) return "prize_already_unlocked";
  return null;
}
export const PRIZE_REMINDER_DEFINITION: ReminderDefinition = {
  ...PRIZE_REMINDER, excludeEntrants: false,
  block: (challenge, eligibility, now) => reminderChallengeBlock(challenge, eligibility, now),
  closesAt: challenge => challengeEntryCutoff(challenge),
};

export const DECEMBER_JOIN_PUSH = {
  id: "december-2026-native-join-invite-v1",
  challengeId: DECEMBER_CHALLENGE_ID,
  title: "Join the FayaFlex Summer Challenge",
  body: "15 Dec – 2 Jan. Win R1,000 on your own or R2,000 with your team. Join any time before it ends – every challenge day counts!",
  confirmation: "SEND_DECEMBER_JOIN_INVITE",
  /** Tapping the notification opens the challenge's entry ("join") card. */
  anchor: "join",
} as const;
export function decemberJoinBlock(challenge: ReminderChallenge | undefined, now: Date): string | null {
  if (!challenge || !isDecemberChallenge(challenge) || challenge.status !== "published" || challenge.finalizedAt ||
      challenge.timezone !== "Africa/Johannesburg" || challenge.teamPrizeCents <= 0 || challenge.individualPrizeCents <= 0)
    return "challenge_unavailable";
  if (now >= challengeJoinCutoff(challenge)) return "entries_closed";
  return null;
}
export const DECEMBER_JOIN_DEFINITION: ReminderDefinition = {
  ...DECEMBER_JOIN_PUSH, excludeEntrants: true,
  block: (challenge, _eligibility, now) => decemberJoinBlock(challenge, now),
  closesAt: challenge => challengeJoinCutoff(challenge),
};

export function readReminderManifest(row: ReminderCampaignRow): ReminderManifest {
  try { return manifestSchema.parse(JSON.parse(row.lastError ?? "")); }
  catch { throw new ChallengeError(409, "REMINDER_SNAPSHOT_INVALID_REVIEW_REQUIRED"); }
}
export function aggregateReminderOutcome(tokens: NativeCampaignToken[], results: NativePushResult[]): ReminderDeliveryStatus {
  if (results.length !== tokens.length || new Set(results.map(r => r.deviceId)).size !== tokens.length ||
      tokens.some(t => !results.some(r => r.deviceId === t.id))) return "uncertain";
  if (results.some(r => r.outcome === "uncertain")) return "uncertain";
  if (results.some(r => r.outcome === "rejected")) return "failed";
  return results.every(r => r.outcome === "accepted") ? "sent" : "uncertain";
}
const emptyCounts = (): ReminderCounts => ({ pending: 0, attempting: 0, sent: 0, failed: 0, skipped: 0, uncertain: 0 });

export class PrizeReminderService {
  constructor(
    private store: ReminderRepository,
    private provider: ReminderProvider,
    private env: NodeJS.ProcessEnv = process.env,
    private now: () => Date = () => new Date(),
    private def: ReminderDefinition = PRIZE_REMINDER_DEFINITION,
  ) {}
  private async requireOwner(session: ReminderSession, id?: string) {
    if (!id) throw new ChallengeError(401, "Authentication required");
    const owner = await session.owner(id);
    if (!owner) throw new ChallengeError(401, "User no longer exists");
    requirePlatformOwner(owner.isPlatformOwner || isConfiguredPlatformOwner(owner.id, this.env.FAYAFLEX_OWNER_USER_ID));
  }
  async preview(ownerId?: string): Promise<ReminderSummary> {
    await this.requireOwner(this.store, ownerId);
    const counts = emptyCounts();
    const campaign = await this.store.campaign();
    let eligibleUsers: number, eligibleDevices: number, status: string;
    let canResumePending = false;
    let blockedReason: string | null = null;
    if (campaign) {
      const manifest = readReminderManifest(campaign);
      eligibleUsers = manifest.targets.length;
      eligibleDevices = manifest.targets.reduce((n, target) => n + target.devices.length, 0);
      const deliveries = await this.store.deliveries();
      for (const delivery of deliveries) {
        const stale = delivery.status === "attempting" &&
          (!delivery.claimedAt || delivery.claimedAt.getTime() <= this.now().getTime() - REMINDER_ATTEMPT_STALE_MS);
        const key = stale ? "uncertain" : delivery.status;
        if (key in counts) counts[key as ReminderDeliveryStatus]++;
        else throw new ChallengeError(409, "REMINDER_DELIVERY_INVALID_REVIEW_REQUIRED");
      }
      status = counts.attempting ? "sending" : counts.pending ? "pending_confirmation"
        : counts.uncertain ? "needs_review" : counts.failed || counts.skipped ? "completed_with_errors" : "completed";
      if (counts.pending > 0) {
        if (this.now() >= campaign.expiresAt) {
          blockedReason = "approval_expired";
          status = counts.uncertain || counts.attempting ? "needs_review" : "expired";
        } else if (this.env.NODE_ENV !== "production") blockedReason = "production_only";
        else if (campaign.status !== "sending") blockedReason = "campaign_not_resumable";
        else if (counts.attempting > 0) blockedReason = "attempts_in_progress";
        else {
          const current = await this.store.challenge(this.now());
          blockedReason = this.def.block(current.challenge, current.eligibility, this.now());
          if (!blockedReason) {
            const pendingIds = new Set(deliveries.filter(d => d.status === "pending").map(d => d.userId));
            const devices: ReminderAudienceRow[] = [];
            for (const target of manifest.targets.filter(t => pendingIds.has(t.userId))) {
              devices.push(...eligibleReminderAudience(await this.store.audience(target.userId))
                .filter(t => target.devices.some(d => d.id === t.id && d.fingerprint === reminderFingerprint(t))));
            }
            blockedReason = devices.length === 0 ? "no_eligible_pending_devices"
              : !devices.every(t => this.provider.ready(t)) ? "providers_unavailable" : null;
          }
        }
        canResumePending = blockedReason === null;
        if (blockedReason && !["expired", "needs_review", "sending"].includes(status)) status = "blocked";
      } else blockedReason = counts.uncertain ? "uncertain_attempts_require_review"
        : counts.attempting ? "attempts_in_progress" : "campaign_already_attempted";
    } else {
      const audience = eligibleReminderAudience(await this.store.audience());
      eligibleUsers = new Set(audience.map(row => row.userId)).size;
      eligibleDevices = audience.length;
      const current = await this.store.challenge(this.now());
      status = this.env.NODE_ENV !== "production" ? "production_only"
        : this.def.block(current.challenge, current.eligibility, this.now()) ??
          (audience.length === 0 ? "no_eligible_devices" : !audience.every(t => this.provider.ready(t)) ? "providers_unavailable" : "ready");
      blockedReason = status === "ready" ? null : status;
    }
    return { campaignId: this.def.id, title: this.def.title, body: this.def.body,
      eligibleUsers, eligibleDevices, status, counts, canSend: !campaign && status === "ready",
      canResumePending, approvalExpiresAt: campaign?.expiresAt.toISOString() ?? null, blockedReason };
  }
  async send(ownerId: string | undefined, confirmation: unknown): Promise<ReminderSummary> {
    await this.requireOwner(this.store, ownerId);
    if (confirmation !== this.def.confirmation) throw new ChallengeError(400, `Explicit ${this.def.confirmation} confirmation required`);
    if (this.env.NODE_ENV !== "production") throw new ChallengeError(409, "Phone push sending is production-only");
    await this.store.transaction(async tx => {
      await this.requireOwner(tx, ownerId);
      const existing = await tx.campaign(true);
      if (existing) { readReminderManifest(existing); return; }
      const now = this.now();
      const current = await tx.challenge(now);
      const block = this.def.block(current.challenge, current.eligibility, now);
      if (block) throw new ChallengeError(409, block);
      const audience = eligibleReminderAudience(await tx.audience());
      if (!audience.length) throw new ChallengeError(409, "no_eligible_devices");
      if (!audience.every(t => this.provider.ready(t))) throw new ChallengeError(409, "providers_unavailable");
      const targets = new Map<string, ReminderManifest["targets"][number]>();
      for (const token of audience) {
        const target = targets.get(token.userId) ?? { userId: token.userId, devices: [] };
        target.devices.push({ id: token.id, fingerprint: reminderFingerprint(token) });
        targets.set(token.userId, target);
      }
      const manifest: ReminderManifest = { kind: "owner-approved-prize-reminder", version: 1,
        approvedBy: ownerId!, approvedAt: now.toISOString(), targets: Array.from(targets.values()) };
      // The existing generic ledger has no metadata column. For THIS campaign
      // only, last_error is a versioned approval/snapshot envelope, never an
      // overwritten error string. No raw tokens are copied. Existing October
      // scheduler only touches its own, different campaign ID.
      await tx.create({
        id: this.def.id, scheduledAt: now,
        expiresAt: new Date(Math.min(now.getTime() + 10 * 60_000, this.def.closesAt(current.challenge!).getTime())),
        snapshotAt: now, status: "sending", lastError: JSON.stringify(manifest),
      }, Array.from(targets.keys()));
    });
    // Explicit requests only. No initializer, scheduler, startup side effect or
    // timer can create/dispatch this campaign. Reconfirmed requests may finish
    // the frozen, never-attempted queue but never requeue uncertain attempts.
    await Promise.all(Array.from({ length: 4 }, () => this.drain()));
    return this.preview(ownerId);
  }
  private async claim(): Promise<{ delivery: ReminderDelivery; tokens: ReminderAudienceRow[] } | null> {
    return this.store.transaction(async tx => {
      const campaign = await tx.campaign(true);
      if (!campaign || campaign.status !== "sending") return null;
      const manifest = readReminderManifest(campaign);
      const now = this.now();
      const deliveries = await tx.deliveries();
      for (const delivery of deliveries) {
        if (delivery.status === "attempting" &&
            (!delivery.claimedAt || delivery.claimedAt.getTime() <= now.getTime() - REMINDER_ATTEMPT_STALE_MS))
          await tx.updateDelivery(delivery.id, "attempting", "uncertain", now);
      }
      const current = await tx.challenge(now);
      const blocked = now >= campaign.expiresAt || this.env.NODE_ENV !== "production" ||
        this.def.block(current.challenge, current.eligibility, now) !== null;
      for (const delivery of deliveries.filter(d => d.status === "pending")) {
        const target = manifest.targets.find(t => t.userId === delivery.userId);
        if (!target) throw new ChallengeError(409, "REMINDER_SNAPSHOT_INVALID_REVIEW_REQUIRED");
        const tokens = eligibleReminderAudience(await tx.audience(delivery.userId))
          .filter(t => target.devices.some(d => d.id === t.id && d.fingerprint === reminderFingerprint(t)));
        if (blocked || !tokens.length) {
          await tx.updateDelivery(delivery.id, "pending", "skipped", now);
          continue;
        }
        if (!tokens.every(t => this.provider.ready(t))) {
          await tx.updateDelivery(delivery.id, "pending", "failed", now);
          continue;
        }
        if (!await tx.updateDelivery(delivery.id, "pending", "attempting", now)) continue;
        await tx.inbox(delivery.userId);
        return { delivery, tokens };
      }
      const remaining = await tx.deliveries();
      if (!remaining.some(d => ["pending", "attempting"].includes(d.status))) await tx.updateCampaign("completed");
      return null;
    });
  }
  private async drain() {
    for (;;) {
      const claim = await this.claim();
      if (!claim) return;
      // Recheck preferences, token ownership, current prize qualification and
      // claim state immediately before the provider, not just at approval.
      const active = await this.store.transaction(async tx => {
        const campaign = await tx.campaign(true);
        const now = this.now();
        const delivery = (await tx.deliveries()).find(d => d.id === claim.delivery.id);
        if (!campaign || campaign.status !== "sending" || now >= campaign.expiresAt ||
            this.env.NODE_ENV !== "production" || delivery?.status !== "attempting") return [];
        const current = await tx.challenge(now);
        if (this.def.block(current.challenge, current.eligibility, now)) return [];
        return eligibleReminderAudience(await tx.audience(claim.delivery.userId))
          .filter(t => claim.tokens.some(original => original.id === t.id && reminderFingerprint(original) === reminderFingerprint(t)));
      });
      let result: ReminderDeliveryStatus = "skipped";
      if (active.length) {
        try { result = aggregateReminderOutcome(active, await this.provider.send(active, reminderPayload(this.def))); }
        catch { result = "uncertain"; }
      }
      // If this write fails after provider submission, the row stays attempting
      // and is subsequently classified uncertain, never pending/retryable.
      await this.store.transaction(async tx => {
        await tx.campaign(true);
        await tx.updateDelivery(claim.delivery.id, "attempting", result, this.now());
      });
    }
  }
}