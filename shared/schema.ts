import { sql, relations } from "drizzle-orm";
import {
  index,
  jsonb,
  pgTable,
  timestamp,
  varchar,
  integer,
  date,
  text,
  boolean,
  uniqueIndex,
  bigint,
  check,
  doublePrecision,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { ChallengeResults, ChallengeStatus } from "./globalChallenge";

// Session storage table for Replit Auth
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)]
);

// User storage table
export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: varchar("username", { length: 100 }).unique().notNull(),
  password: text("password"),
  email: varchar("email").unique().notNull(),
  appleId: varchar("apple_id").unique(),
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  avatarId: varchar("avatar_id"), // Fitness-themed avatar selection
  // Location hierarchy for geo rankings (denormalized for fast queries)
  continentId: varchar("continent_id"),
  countryId: varchar("country_id"),
  regionId: varchar("region_id"),
  townId: varchar("town_id"),
  bmr: integer("bmr"),
  notificationPrefs: jsonb("notification_prefs"),
  isPlatformOwner: boolean("is_platform_owner").notNull().default(false),
  lastKnownGlobalRank: integer("last_known_global_rank"),
  // Default privacy treatment for GPS routes attached to auto-posted workouts.
  // 'exact' = show the full route, 'fuzzed' = trim ~200m off both ends to hide
  // start/finish (default), 'hidden' = don't show the route at all.
  routePrivacyDefault: varchar("route_privacy_default", { length: 16 }).default("fuzzed"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  activities: many(activities),
  teamMemberships: many(teamMembers),
  ownedTeams: many(teams),
  notifications: many(notifications),
  passkeys: many(passkeys),
}));

// A durable, one-time outbound campaign. Apply schema migrations before enabling
// the production worker; application startup never creates tables.
export const emailCampaigns = pgTable("email_campaigns", {
  id: varchar("id", { length: 100 }).primaryKey(),
  subject: text("subject").notNull(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  status: varchar("status", { length: 24 }).notNull().default("scheduled"),
  snapshotAt: timestamp("snapshot_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const emailCampaignDeliveries = pgTable("email_campaign_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id", { length: 100 }).notNull().references(() => emailCampaigns.id),
  userId: varchar("user_id").notNull(), // no FK: account deletion must not erase delivery history
  email: text("email").notNull(),
  username: text("username").notNull(),
  tokenHash: varchar("token_hash", { length: 64 }).unique(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  errorCode: varchar("error_code", { length: 64 }),
  errorCategory: varchar("error_category", { length: 32 }),
}, (table) => [
  uniqueIndex("email_campaign_deliveries_campaign_email_uq").on(table.campaignId, table.email),
  index("email_campaign_deliveries_queue_idx").on(table.campaignId, table.status),
]);

// Manual owner-authorized retry is a separate audit trail; original deliveries never change.
export const emailCampaignRetries = pgTable("email_campaign_retries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sourceDeliveryId: varchar("source_delivery_id").notNull().references(() => emailCampaignDeliveries.id),
  actorId: varchar("actor_id").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  tokenHash: varchar("token_hash", { length: 64 }).unique(),
  requestedAt: timestamp("requested_at", { withTimezone: true }).notNull().defaultNow(),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  errorCode: varchar("error_code", { length: 64 }),
  smtpResponseCode: integer("smtp_response_code"),
  errorCategory: varchar("error_category", { length: 32 }),
}, table => [
  uniqueIndex("email_campaign_retries_source_uq").on(table.sourceDeliveryId),
  index("email_campaign_retries_queue_idx").on(table.status, table.claimedAt),
]);

// Append-only evidence of each owner-authorized restart. Never erase the prior
// outcome when the single retry row for a source is requeued.
export const emailCampaignRetryRecoveries = pgTable("email_campaign_retry_recoveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  retryId: varchar("retry_id").notNull().references(() => emailCampaignRetries.id),
  actorId: varchar("actor_id").notNull(),
  recoveredAt: timestamp("recovered_at", { withTimezone: true }).notNull(),
  priorStatus: varchar("prior_status", { length: 20 }).notNull(),
  priorErrorCode: varchar("prior_error_code", { length: 64 }),
  priorSmtpResponseCode: integer("prior_smtp_response_code"),
  priorErrorCategory: varchar("prior_error_category", { length: 32 }),
  priorRequestedAt: timestamp("prior_requested_at", { withTimezone: true }).notNull(),
  priorClaimedAt: timestamp("prior_claimed_at", { withTimezone: true }),
  priorFinishedAt: timestamp("prior_finished_at", { withTimezone: true }),
}, table => [index("email_campaign_retry_recoveries_retry_idx").on(table.retryId)]);

export const emailUnsubscribes = pgTable("email_unsubscribes", {
  email: text("email").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Native October push campaign. The campaign row serializes claims/cancellation.
export const challengePushCampaigns = pgTable("challenge_push_campaigns", {
  id: varchar("id", { length: 100 }).primaryKey(),
  scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  status: varchar("status", { length: 24 }).notNull().default("scheduled"),
  snapshotAt: timestamp("snapshot_at", { withTimezone: true }),
  lastError: text("last_error"),
});

export const challengePushDeliveries = pgTable("challenge_push_deliveries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id", { length: 100 }).notNull().references(() => challengePushCampaigns.id),
  userId: varchar("user_id").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  claimedAt: timestamp("claimed_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("challenge_push_delivery_user_uq").on(table.campaignId, table.userId),
  index("challenge_push_delivery_queue_idx").on(table.campaignId, table.status),
]);

// Teams table
export const teams = pgTable("teams", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  ownerId: varchar("owner_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  inviteCode: varchar("invite_code", { length: 50 }).unique().notNull(),
  status: varchar("status", { length: 20 }).default("active").notNull(), // 'active' or 'archived'
  createdAt: timestamp("created_at").defaultNow(),
});

export const teamsRelations = relations(teams, ({ one, many }) => ({
  owner: one(users, {
    fields: [teams.ownerId],
    references: [users.id],
  }),
  members: many(teamMembers),
}));

// Team members junction table
export const teamMembers = pgTable("team_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at").defaultNow(),
});

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
}));

// Activities table
export const activities = pgTable("activities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  date: date("date").notNull(),
  calories: integer("calories").notNull().default(0),
  steps: integer("steps").notNull().default(0),
  workoutType: varchar("workout_type", { length: 100 }),
  durationMinutes: integer("duration_minutes"),
  distanceMeters: integer("distance_meters"),
  avgHeartRate: integer("avg_heart_rate"),
  elevationGainMeters: integer("elevation_gain_meters"),
  source: varchar("source", { length: 50 }).default("manual"), // 'manual', 'apple_health', 'android_health', 'huawei_health'
  attachmentUrl: text("attachment_url"), // URL/path to uploaded evidence attachment
  notes: text("notes"), // Optional user-entered notes/caption that ride along onto the auto-generated feed post
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").$onUpdate(() => new Date()),
});

// Prior scoring versions survive edits/deletions; no FK intentionally, so an
// account deletion cannot rewrite a competition's historical scores.
export const activityScoreRevisions = pgTable("activity_score_revisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  activityId: varchar("activity_id").notNull(),
  userId: varchar("user_id").notNull(),
  date: date("date").notNull(),
  calories: integer("calories").notNull(),
  // Null for revisions predating provenance tracking; unknown is review-required.
  source: varchar("source", { length: 50 }),
  attachmentUrl: text("attachment_url"),
  effectiveAt: timestamp("effective_at").notNull(),
  supersededAt: timestamp("superseded_at").notNull(),
}, (table) => [index("activity_score_revisions_user_date_idx").on(table.userId, table.date)]);

export const globalChallenges = pgTable("global_challenges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: varchar("title", { length: 200 }).notNull(),
  description: text("description").notNull().default(""),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  timezone: varchar("timezone", { length: 50 }).notNull().default("Africa/Johannesburg"),
  teamPrizeCents: integer("team_prize_cents").notNull().default(0),
  individualPrizeCents: integer("individual_prize_cents").notNull().default(0),
  status: varchar("status", { length: 20 }).$type<ChallengeStatus>().notNull().default("draft"),
  createdBy: varchar("created_by").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  finalizedAt: timestamp("finalized_at"),
  results: jsonb("results").$type<ChallengeResults>(),
});

export const globalChallengeEntries = pgTable("global_challenge_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  challengeId: varchar("challenge_id").notNull().references(() => globalChallenges.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull(),
  teamId: varchar("team_id"),
  userName: text("user_name").notNull(),
  teamName: text("team_name"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("global_challenge_entries_challenge_user_unique").on(table.challengeId, table.userId),
]);

export const globalChallengeActivityReviews = pgTable("global_challenge_activity_reviews", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  challengeId: varchar("challenge_id").notNull().references(() => globalChallenges.id, { onDelete: "cascade" }),
  activityId: varchar("activity_id").notNull(),
  effectiveAt: timestamp("effective_at").notNull(),
  approved: boolean("approved").notNull(),
  reviewedBy: varchar("reviewed_by").notNull(),
  reviewedAt: timestamp("reviewed_at").notNull().defaultNow(),
}, table => [
  uniqueIndex("global_challenge_activity_review_version_unique").on(table.challengeId, table.activityId, table.effectiveAt),
]);
// A durable exclusion, independent of the removed feed post. Source totals
// retain this deduction on re-sync; the record also suppresses auto-reposting.
export const healthCalorieCorrections = pgTable("health_calorie_corrections", {
  postId: varchar("post_id").primaryKey(),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 50 }).notNull(),
  externalId: varchar("external_id", { length: 255 }).notNull(),
  date: date("date").notNull(),
  calories: integer("calories").notNull(),
  beforeCalories: integer("before_calories").notNull(),
  afterCalories: integer("after_calories").notNull(),
  actorId: varchar("actor_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [
  uniqueIndex("health_correction_workout_unique").on(table.userId, table.source, table.externalId),
  index("health_correction_day_idx").on(table.userId, table.source, table.date),
]);

export const syncedWorkouts = pgTable("synced_workouts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 50 }).notNull(), // apple_health | android_health | huawei_health | garmin
  externalId: varchar("external_id", { length: 255 }).notNull(),
  feedPostId: varchar("feed_post_id"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  userSourceExternalUnique: uniqueIndex("synced_workouts_user_source_external_unique").on(table.userId, table.source, table.externalId),
}));

export const activitiesRelations = relations(activities, ({ one }) => ({
  user: one(users, {
    fields: [activities.userId],
    references: [users.id],
  }),
}));

// Device connections table
export const deviceConnections = pgTable("device_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  provider: varchar("provider", { length: 50 }).notNull(), // 'apple_health', 'android_health', 'huawei_health'
  isConnected: boolean("is_connected").default(false),
  lastSyncAt: timestamp("last_sync_at"),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  userProviderUnique: uniqueIndex("device_connections_user_provider_unique").on(table.userId, table.provider),
}));

export const deviceConnectionsRelations = relations(deviceConnections, ({ one }) => ({
  user: one(users, {
    fields: [deviceConnections.userId],
    references: [users.id],
  }),
}));

// Types and schemas
export type UpsertUser = typeof users.$inferInsert;
export type User = typeof users.$inferSelect;
export const insertUserSchema = createInsertSchema(users).omit({
  isPlatformOwner: true,
  id: true,
  createdAt: true,
  updatedAt: true,
  profileImageUrl: true,
  avatarId: true,
}).extend({
  username: z.string().min(3, "Username must be at least 3 characters").max(100),
  password: z.string().min(6, "Password must be at least 6 characters"),
  email: z.string().email("Please enter a valid email address"),
});
export type InsertUser = z.infer<typeof insertUserSchema>;

export type Team = typeof teams.$inferSelect;
export const insertTeamSchema = createInsertSchema(teams).omit({
  id: true,
  inviteCode: true,
  createdAt: true,
});
export type InsertTeam = z.infer<typeof insertTeamSchema>;

export type TeamMember = typeof teamMembers.$inferSelect;
export const insertTeamMemberSchema = createInsertSchema(teamMembers).omit({
  id: true,
  joinedAt: true,
});
export type InsertTeamMember = z.infer<typeof insertTeamMemberSchema>;

export type Activity = typeof activities.$inferSelect;
export const insertActivitySchema = createInsertSchema(activities)
  .omit({
    updatedAt: true,
    id: true,
    createdAt: true,
    userId: true,
  })
  .extend({
    calories: z.number().int().min(0).max(2147483647),
    // Server-side validation for attachment images. Evidence images are now
    // stored as base64 data URLs (persisted in the DB so they survive deploys
    // and the 24h evidence cleanup). Legacy `/uploads/evidence/...` file paths
    // are still accepted for backward compatibility with older clients/data.
    attachmentUrl: z.string().nullable().optional().refine(
      (val) => {
        if (!val) return true; // Optional field, accepts null and undefined

        // Guard against oversized payloads posted directly to the API.
        // Recompressed evidence is small (1600px webp); cap base64 at ~12MB.
        if (val.startsWith('data:image/')) {
          return val.length <= 12_000_000;
        }
        return val.startsWith('/uploads/evidence/');
      },
      {
        message: "Invalid attachment: must be an image data URL (max ~12MB) or evidence file path"
      }
    ),
  });
export type InsertActivity = z.infer<typeof insertActivitySchema>;

export type DeviceConnection = typeof deviceConnections.$inferSelect;

// Passkeys table for WebAuthn/biometric authentication
export const passkeys = pgTable("passkeys", {
  id: text("id").primaryKey(), // credentialID from WebAuthn
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  credentialPublicKey: text("credential_public_key").notNull(), // Base64 encoded public key
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  deviceType: varchar("device_type", { length: 50 }), // 'platform' or 'cross-platform'
  backedUp: boolean("backed_up").default(false),
  transports: text("transports"), // JSON array of transport types
  createdAt: timestamp("created_at").defaultNow(),
});

export const passkeysRelations = relations(passkeys, ({ one }) => ({
  user: one(users, {
    fields: [passkeys.userId],
    references: [users.id],
  }),
}));

export type Passkey = typeof passkeys.$inferSelect;
export const insertPasskeySchema = createInsertSchema(passkeys).omit({
  createdAt: true,
});
export type InsertPasskey = z.infer<typeof insertPasskeySchema>;

// Password reset tokens table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: varchar("token", { length: 255 }).notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  used: boolean("used").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const passwordResetTokensRelations = relations(passwordResetTokens, ({ one }) => ({
  user: one(users, {
    fields: [passwordResetTokens.userId],
    references: [users.id],
  }),
}));

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;
export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({
  id: true,
  createdAt: true,
});
export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;

// Daily notifications table
export const notifications = pgTable("notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  type: varchar("type", { length: 50 }).notNull(), // 'daily_goal', 'team_leader', 'global_leader'
  date: date("date").notNull(), // The day this notification is for
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  userDateTypeUnique: uniqueIndex("notifications_user_date_type_unique").on(table.userId, table.date, table.type),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

export type Notification = typeof notifications.$inferSelect;
export const insertNotificationSchema = createInsertSchema(notifications).omit({
  id: true,
  createdAt: true,
});
export type InsertNotification = z.infer<typeof insertNotificationSchema>;

// In-app notifications center — a persistent log of every alert sent to the user
// (push notifications, reactions, comments, team activity, monthly winners, etc.).
// Separate from `notifications` (which holds daily motivational messages).
// Delivery reservations survive inbox deletion; never FK these to inbox rows.
export const pushEngagementClaims = pgTable("push_engagement_claims", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(),
  engagementKey: text("engagement_key").notNull(),
  reservedAt: timestamp("reserved_at").notNull(),
}, table => [
  index("push_engagement_claims_user_time").on(table.userId, table.reservedAt),
  index("push_engagement_claims_user_key").on(table.userId, table.engagementKey),
]);

export const appNotifications = pgTable("app_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 50 }).notNull(), // matches NotificationType in pushService
  title: text("title").notNull(),
  body: text("body").notNull(),
  link: text("link"), // optional in-app deep link, e.g. "/teams/abc"
  data: jsonb("data"), // optional extra payload (ids, etc.)
  isRead: boolean("is_read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  userCreatedIdx: index("app_notifications_user_created_idx").on(table.userId, table.createdAt),
  userUnreadIdx: index("app_notifications_user_unread_idx").on(table.userId, table.isRead),
}));

export type AppNotification = typeof appNotifications.$inferSelect;
export const insertAppNotificationSchema = createInsertSchema(appNotifications).omit({
  id: true,
  createdAt: true,
  isRead: true,
});
export type InsertAppNotification = z.infer<typeof insertAppNotificationSchema>;

// Monthly team winners table (Victory Wall)
export const monthlyWinners = pgTable("monthly_winners", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  month: integer("month").notNull(), // 1-12
  year: integer("year").notNull(),
  totalCalories: integer("total_calories").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  teamMonthYearUnique: uniqueIndex("monthly_winners_team_month_year_unique").on(table.teamId, table.month, table.year),
}));

export const monthlyWinnersRelations = relations(monthlyWinners, ({ one }) => ({
  team: one(teams, {
    fields: [monthlyWinners.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [monthlyWinners.userId],
    references: [users.id],
  }),
}));

export type MonthlyWinner = typeof monthlyWinners.$inferSelect;
export const insertMonthlyWinnerSchema = createInsertSchema(monthlyWinners).omit({
  id: true,
  createdAt: true,
});
export type InsertMonthlyWinner = z.infer<typeof insertMonthlyWinnerSchema>;

// Activity reactions table (thumbs up/down)
export const activityReactions = pgTable("activity_reactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  activityId: varchar("activity_id")
    .notNull()
    .references(() => activities.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 20 }).notNull(), // 'thumbs_up' or 'thumbs_down'
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => ({
  activityUserUnique: uniqueIndex("activity_reactions_activity_user_unique").on(table.activityId, table.userId),
}));

export const activityReactionsRelations = relations(activityReactions, ({ one }) => ({
  activity: one(activities, {
    fields: [activityReactions.activityId],
    references: [activities.id],
  }),
  user: one(users, {
    fields: [activityReactions.userId],
    references: [users.id],
  }),
}));

export type ActivityReaction = typeof activityReactions.$inferSelect;
export const insertActivityReactionSchema = createInsertSchema(activityReactions).omit({
  id: true,
  createdAt: true,
});
export type InsertActivityReaction = z.infer<typeof insertActivityReactionSchema>;

// Activity comments table
export const activityComments = pgTable("activity_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  activityId: varchar("activity_id")
    .notNull()
    .references(() => activities.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const activityCommentsRelations = relations(activityComments, ({ one }) => ({
  activity: one(activities, {
    fields: [activityComments.activityId],
    references: [activities.id],
  }),
  user: one(users, {
    fields: [activityComments.userId],
    references: [users.id],
  }),
}));

export type ActivityComment = typeof activityComments.$inferSelect;
export const insertActivityCommentSchema = createInsertSchema(activityComments).omit({
  id: true,
  createdAt: true,
});
export type InsertActivityComment = z.infer<typeof insertActivityCommentSchema>;

// User badges/achievements table
export const userBadges = pgTable("user_badges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  badgeType: varchar("badge_type", { length: 50 }).notNull(), // 'first_activity', 'streak_3', 'streak_7', 'streak_30', 'steps_10k', 'calories_1k', 'workouts_10', 'top_10', 'champion'
  earnedAt: timestamp("earned_at").defaultNow(),
  metadata: jsonb("metadata"), // Optional extra data (e.g., streak count, month/year for champion)
}, (table) => ({
  userBadgeUnique: uniqueIndex("user_badges_user_badge_unique").on(table.userId, table.badgeType),
}));

export const userBadgesRelations = relations(userBadges, ({ one }) => ({
  user: one(users, {
    fields: [userBadges.userId],
    references: [users.id],
  }),
}));

export type UserBadge = typeof userBadges.$inferSelect;
export const insertUserBadgeSchema = createInsertSchema(userBadges).omit({
  id: true,
  earnedAt: true,
});
export type InsertUserBadge = z.infer<typeof insertUserBadgeSchema>;

// Personal bests table for tracking user records
export const personalBests = pgTable("personal_bests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  metric: varchar("metric", { length: 50 }).notNull(), // 'daily_calories', 'daily_steps', 'daily_score', 'monthly_score', 'streak'
  value: integer("value").notNull(),
  achievedAt: timestamp("achieved_at").defaultNow(),
  metadata: jsonb("metadata"), // Optional extra data (e.g., date achieved, month/year)
}, (table) => ({
  userMetricUnique: uniqueIndex("personal_bests_user_metric_unique").on(table.userId, table.metric),
}));

export const personalBestsRelations = relations(personalBests, ({ one }) => ({
  user: one(users, {
    fields: [personalBests.userId],
    references: [users.id],
  }),
}));

export type PersonalBest = typeof personalBests.$inferSelect;
export const insertPersonalBestSchema = createInsertSchema(personalBests).omit({
  id: true,
  achievedAt: true,
});
export type InsertPersonalBest = z.infer<typeof insertPersonalBestSchema>;

// Locations table for hierarchical geo ranking
export const locations = pgTable("locations", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: varchar("name", { length: 255 }).notNull(),
  type: varchar("type", { length: 20 }).notNull(), // 'continent', 'country', 'region', 'town'
  parentId: varchar("parent_id").references((): any => locations.id, { onDelete: "cascade" }),
  isoCode: varchar("iso_code", { length: 10 }), // ISO country/region codes where applicable
  sortOrder: integer("sort_order").default(0),
});

export const locationsRelations = relations(locations, ({ one, many }) => ({
  parent: one(locations, {
    fields: [locations.parentId],
    references: [locations.id],
    relationName: "parentChild",
  }),
  children: many(locations, { relationName: "parentChild" }),
}));

export type Location = typeof locations.$inferSelect;
export const insertLocationSchema = createInsertSchema(locations).omit({
  id: true,
});
export type InsertLocation = z.infer<typeof insertLocationSchema>;

// Goal Journeys / Quests table
export const userGoals = pgTable("user_goals", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  goalType: varchar("goal_type", { length: 20 }).notNull(), // 'daily' or 'weekly'
  category: varchar("category", { length: 20 }).notNull(), // 'calories', 'steps', 'workouts'
  targetValue: integer("target_value").notNull(),
  currentValue: integer("current_value").default(0).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  isCompleted: boolean("is_completed").default(false).notNull(),
  completedAt: timestamp("completed_at"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const userGoalsRelations = relations(userGoals, ({ one }) => ({
  user: one(users, {
    fields: [userGoals.userId],
    references: [users.id],
  }),
}));

export type UserGoal = typeof userGoals.$inferSelect;
export const insertUserGoalSchema = createInsertSchema(userGoals).omit({
  id: true,
  currentValue: true,
  isCompleted: true,
  completedAt: true,
  createdAt: true,
});
export type InsertUserGoal = z.infer<typeof insertUserGoalSchema>;

// Challenges table for 1v1 teammate competitions
export const challenges = pgTable("challenges", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  challengerId: varchar("challenger_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  opponentId: varchar("opponent_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  teamId: varchar("team_id")
    .references(() => teams.id, { onDelete: "cascade" }),
  metric: varchar("metric", { length: 20 }).notNull(), // 'calories', 'steps', 'workouts'
  durationDays: integer("duration_days").notNull(), // 3, 7, 14, 30
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // 'pending', 'active', 'declined', 'cancelled', 'completed'
  winnerId: varchar("winner_id").references(() => users.id),
  challengerScore: integer("challenger_score").default(0),
  opponentScore: integer("opponent_score").default(0),
  message: text("message"),
  createdAt: timestamp("created_at").defaultNow(),
  respondedAt: timestamp("responded_at"),
  completedAt: timestamp("completed_at"),
});

export const challengesRelations = relations(challenges, ({ one }) => ({
  challenger: one(users, {
    fields: [challenges.challengerId],
    references: [users.id],
    relationName: "challengerChallenges",
  }),
  opponent: one(users, {
    fields: [challenges.opponentId],
    references: [users.id],
    relationName: "opponentChallenges",
  }),
  winner: one(users, {
    fields: [challenges.winnerId],
    references: [users.id],
    relationName: "wonChallenges",
  }),
  team: one(teams, {
    fields: [challenges.teamId],
    references: [teams.id],
  }),
}));

export type Challenge = typeof challenges.$inferSelect;
export const insertChallengeSchema = createInsertSchema(challenges).omit({
  id: true,
  status: true,
  winnerId: true,
  challengerScore: true,
  opponentScore: true,
  createdAt: true,
  respondedAt: true,
  completedAt: true,
});
export type InsertChallenge = z.infer<typeof insertChallengeSchema>;

export const createChallengeSchema = z.object({
  opponentId: z.string().min(1, "Opponent is required"),
  teamId: z.string().optional(),
  metric: z.enum(["calories", "steps", "workouts"], { error: "Metric is required" }),
  durationDays: z.number().int().min(1).max(30),
  message: z.string().optional(),
});

// Messages table for teammate messaging
export const messages = pgTable("messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  senderId: varchar("sender_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  recipientId: varchar("recipient_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const messagesRelations = relations(messages, ({ one }) => ({
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
    relationName: "sentMessages",
  }),
  recipient: one(users, {
    fields: [messages.recipientId],
    references: [users.id],
    relationName: "receivedMessages",
  }),
}));

export type Message = typeof messages.$inferSelect;
export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  isRead: true,
  createdAt: true,
});
export type InsertMessage = z.infer<typeof insertMessageSchema>;

// Team messages table for team chat wall
export const teamMessages = pgTable("team_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const teamMessagesRelations = relations(teamMessages, ({ one }) => ({
  team: one(teams, {
    fields: [teamMessages.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [teamMessages.userId],
    references: [users.id],
  }),
}));

export type TeamMessage = typeof teamMessages.$inferSelect;
export const insertTeamMessageSchema = createInsertSchema(teamMessages).omit({
  id: true,
  createdAt: true,
});
export type InsertTeamMessage = z.infer<typeof insertTeamMessageSchema>;

// Feed posts table — user-created posts (text + optional image), shown in the "For You" feed
// Append-only team events are separate from member-authored posts.
export const teamFeedEvents = pgTable("team_feed_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  eventKey: text("event_key").notNull().unique(),
  teamId: varchar("team_id").notNull().references(() => teams.id, { onDelete: "cascade" }),
  actorId: varchar("actor_id").references(() => users.id, { onDelete: "set null" }),
  kind: varchar("kind", { length: 30 }).notNull(),
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  occurredAt: timestamp("occurred_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [index("team_feed_events_page_idx").on(table.teamId, table.occurredAt, table.id)]);

// Last observed source state, not a copy of user data or a database backup.
export const teamEventObservations = pgTable("team_event_observations", {
  key: text("key").primaryKey(),
  value: integer("value").notNull(),
  revision: integer("revision").notNull().default(0),
  observedAt: timestamp("observed_at").notNull(),
});

export const feedPosts = pgTable("feed_posts", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  // Google-encoded polyline of the workout's GPS route (HKWorkoutRoute on
  // iOS). Optional — only present for outdoor workouts that recorded GPS.
  routePolyline: text("route_polyline"),
  // Snapshot of the user's privacy preference at the moment of posting, so
  // changing the default later doesn't retroactively expose old routes.
  // 'exact' | 'fuzzed' | 'hidden'.
  routePrivacy: varchar("route_privacy", { length: 16 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const feedPostsRelations = relations(feedPosts, ({ one, many }) => ({
  user: one(users, {
    fields: [feedPosts.userId],
    references: [users.id],
  }),
  likes: many(feedPostLikes),
  comments: many(feedPostComments),
}));

// Captured only as workouts arrive after rollout; never infer historic sharing
// from matching captions. postedId remains a tombstone when a post is deleted.
export const workoutShareCandidates = pgTable("workout_share_candidates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  source: varchar("source", { length: 50 }).notNull(),
  externalId: varchar("external_id", { length: 255 }).notNull(),
  activityId: varchar("activity_id").references(() => activities.id, { onDelete: "cascade" }),
  activityVersion: timestamp("activity_version"),
  workoutType: varchar("workout_type", { length: 100 }).notNull(),
  durationMinutes: doublePrecision("duration_minutes"),
  calories: doublePrecision("calories"),
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  routePolyline: text("route_polyline"),
  routePrivacy: varchar("route_privacy", { length: 16 }),
  occurredAt: timestamp("occurred_at").notNull(),
  postedId: varchar("posted_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, table => [
  uniqueIndex("workout_share_candidates_identity").on(table.userId, table.source, table.externalId),
  index("workout_share_candidates_recent").on(table.userId, table.occurredAt),
]);

export const teamFeedReactions = pgTable("team_feed_reactions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  postId: varchar("post_id").references(() => feedPosts.id, { onDelete: "cascade" }),
  eventId: varchar("event_id").references(() => teamFeedEvents.id, { onDelete: "cascade" }),
  reaction: varchar("reaction", { length: 10 }).notNull(),
}, table => [
  uniqueIndex("team_feed_reactions_post_user_unique").on(table.postId, table.userId),
  uniqueIndex("team_feed_reactions_event_user_unique").on(table.eventId, table.userId),
  check("team_feed_reactions_one_target", sql`(${table.postId} IS NULL) <> (${table.eventId} IS NULL)`),
  check("team_feed_reactions_valid_value", sql`${table.reaction} IN ('strong', 'fire', 'clap')`),
]);

export type FeedPost = typeof feedPosts.$inferSelect;
export const insertFeedPostSchema = createInsertSchema(feedPosts).omit({
  id: true,
  userId: true,
  createdAt: true,
});
export type InsertFeedPost = z.infer<typeof insertFeedPostSchema>;

// Feed post likes
export const feedPostLikes = pgTable("feed_post_likes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postId: varchar("post_id")
    .notNull()
    .references(() => feedPosts.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  postUserUnique: uniqueIndex("feed_post_likes_post_user_unique").on(table.postId, table.userId),
}));

export const feedPostLikesRelations = relations(feedPostLikes, ({ one }) => ({
  post: one(feedPosts, {
    fields: [feedPostLikes.postId],
    references: [feedPosts.id],
  }),
  user: one(users, {
    fields: [feedPostLikes.userId],
    references: [users.id],
  }),
}));

export type FeedPostLike = typeof feedPostLikes.$inferSelect;

// Feed post comments
export const feedPostComments = pgTable("feed_post_comments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  postId: varchar("post_id")
    .notNull()
    .references(() => feedPosts.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const feedPostCommentsRelations = relations(feedPostComments, ({ one }) => ({
  post: one(feedPosts, {
    fields: [feedPostComments.postId],
    references: [feedPosts.id],
  }),
  user: one(users, {
    fields: [feedPostComments.userId],
    references: [users.id],
  }),
}));

export type FeedPostComment = typeof feedPostComments.$inferSelect;
export const insertFeedPostCommentSchema = createInsertSchema(feedPostComments).omit({
  id: true,
  userId: true,
  createdAt: true,
});
export type InsertFeedPostComment = z.infer<typeof insertFeedPostCommentSchema>;

// Push notification tokens — one row per device/browser per user
export const pushTokens = pgTable("push_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull(),
  platform: varchar("platform", { length: 20 }).notNull(), // 'ios', 'android', 'web'
  // For web push: stores the full PushSubscription endpoint+keys as JSON
  // For native: stores the FCM/APNs token
  webSubscription: jsonb("web_subscription"),
  lastSeenAt: timestamp("last_seen_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  userTokenUnique: uniqueIndex("push_tokens_user_token_unique").on(table.userId, table.token),
}));

export const pushTokensRelations = relations(pushTokens, ({ one }) => ({
  user: one(users, {
    fields: [pushTokens.userId],
    references: [users.id],
  }),
}));

export type PushToken = typeof pushTokens.$inferSelect;
export const insertPushTokenSchema = createInsertSchema(pushTokens).omit({
  id: true,
  userId: true,
  lastSeenAt: true,
  createdAt: true,
});
export type InsertPushToken = z.infer<typeof insertPushTokenSchema>;

// Per-user notification preferences (defaults to all on if null)
export const notificationPrefsSchema = z.object({
  teammateActivity: z.boolean().default(true),
  closeRank: z.boolean().default(true),
  challengeDeadline: z.boolean().default(true),
  challengeAnnouncement: z.boolean().default(true),
  dailyReminder: z.boolean().default(true),
  teamMessage: z.boolean().default(true),
  reaction: z.boolean().default(true),
  comment: z.boolean().default(true),
  directMessage: z.boolean().default(true),
  monthlyWinner: z.boolean().default(true),
  rankChange: z.boolean().default(true),
});
// Partial updates must not fill in defaults for omitted keys (zod 4 applies
// defaults inside optional fields), or one toggle would reset every other preference.
export const notificationPrefsPatchSchema = z.object(
  Object.fromEntries(Object.keys(notificationPrefsSchema.shape).map(key => [key, z.boolean().optional()])) as
    { [K in keyof typeof notificationPrefsSchema.shape]: z.ZodOptional<z.ZodBoolean> },
);
export type NotificationPrefs = z.infer<typeof notificationPrefsSchema>;
export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  teammateActivity: true,
  closeRank: true,
  challengeDeadline: true,
  challengeAnnouncement: true,
  dailyReminder: true,
  teamMessage: true,
  reaction: true,
  comment: true,
  directMessage: true,
  monthlyWinner: true,
  rankChange: true,
};

// Maximum number of members allowed in a single team. Smaller teams keep
// daily competition feeling personal — anything over ~20 trends toward
// anonymity and lower engagement.
export const MAX_TEAM_MEMBERS = 20;

// ─────────────────────────────────────────────────────────────────────────
// Team Stakes
// Intra-team: members of one team opt in and compete head-to-head as
// individuals (opponentTeamId IS NULL).
// Inter-team: one team challenges another; both teams compete as aggregates
// (opponentTeamId is set; the opponent team owner accepts to start).
// All stakes are scored on total active calories in [startDate, endDate].
// ─────────────────────────────────────────────────────────────────────────
export const stakes = pgTable("stakes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  teamId: varchar("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  opponentTeamId: varchar("opponent_team_id")
    .references(() => teams.id, { onDelete: "cascade" }),
  creatorId: varchar("creator_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 120 }).notNull(),
  description: text("description"),
  stakeAmount: text("stake_amount"), // free-text "what's on the line" (e.g. "Loser buys post-workout smoothies")
  metric: varchar("metric", { length: 20 }).notNull().default("calories"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"),
  // pending → active → completed | declined | cancelled
  winnerUserId: varchar("winner_user_id").references(() => users.id),
  winnerTeamId: varchar("winner_team_id").references(() => teams.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  completedAt: timestamp("completed_at"),
});

export const stakesRelations = relations(stakes, ({ one, many }) => ({
  team: one(teams, {
    fields: [stakes.teamId],
    references: [teams.id],
    relationName: "stakeHostTeam",
  }),
  opponentTeam: one(teams, {
    fields: [stakes.opponentTeamId],
    references: [teams.id],
    relationName: "stakeOpponentTeam",
  }),
  creator: one(users, {
    fields: [stakes.creatorId],
    references: [users.id],
  }),
  participants: many(stakeParticipants),
}));

export const stakeParticipants = pgTable("stake_participants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  stakeId: varchar("stake_id")
    .notNull()
    .references(() => stakes.id, { onDelete: "cascade" }),
  userId: varchar("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  teamId: varchar("team_id")
    .notNull()
    .references(() => teams.id, { onDelete: "cascade" }),
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
}, (table) => ({
  stakeUserUnique: uniqueIndex("stake_participants_stake_user_unique").on(table.stakeId, table.userId),
}));

export const stakeParticipantsRelations = relations(stakeParticipants, ({ one }) => ({
  stake: one(stakes, {
    fields: [stakeParticipants.stakeId],
    references: [stakes.id],
  }),
  user: one(users, {
    fields: [stakeParticipants.userId],
    references: [users.id],
  }),
  team: one(teams, {
    fields: [stakeParticipants.teamId],
    references: [teams.id],
  }),
}));

export type Stake = typeof stakes.$inferSelect;
export type StakeParticipant = typeof stakeParticipants.$inferSelect;

export const insertStakeSchema = createInsertSchema(stakes).omit({
  id: true,
  status: true,
  winnerUserId: true,
  winnerTeamId: true,
  createdAt: true,
  completedAt: true,
});
export type InsertStake = z.infer<typeof insertStakeSchema>;

// Stake creation payload (validated at the API boundary)
export const createStakeSchema = z.object({
  teamId: z.string().min(1, "Team is required"),
  opponentTeamId: z.string().optional().nullable(),
  title: z.string().min(3, "Title must be at least 3 characters").max(120),
  description: z.string().optional(),
  stakeAmount: z.string().optional(),
  durationDays: z.number().int().min(1).max(60),
  // metric is currently fixed to calories but kept here so we can open this up later
  metric: z.enum(["calories", "steps", "workouts"]).default("calories"),
});
export type CreateStakeInput = z.infer<typeof createStakeSchema>;

// One complete, replaceable source snapshot per store reporting date.
export const storeDownloadDays = pgTable('store_download_days', {
  store: text('store').$type<import('./storeDownloads').Store>().notNull(),
  day: date('day').notNull(),
  entries: jsonb('entries').$type<import('./storeDownloads').Entry[]>().notNull(),
}, t => [uniqueIndex('store_download_day_unique').on(t.store,t.day)]);

// One row per confirmed invite membership; retain anonymous totals on departure.
export const inviteAcceptances = pgTable('invite_acceptances', {
  id: varchar('id').primaryKey().default(sql`gen_random_uuid()`),
  membershipId: varchar('membership_id').unique().references(() => teamMembers.id, { onDelete: 'set null' }),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }).notNull().default(sql`clock_timestamp()`),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
}, table => [index('invite_acceptances_time').on(table.acceptedAt)]);

// Positive provenance: only manual composer posts made during the response window.
export const invitePosts = pgTable('invite_posts', {
  postId: varchar('post_id').notNull().references(() => feedPosts.id, { onDelete: 'cascade' }),
  acceptanceId: varchar('acceptance_id').notNull().references(() => inviteAcceptances.id, { onDelete: 'cascade' }),
}, table => [uniqueIndex('invite_posts_pair').on(table.postId, table.acceptanceId)]);
