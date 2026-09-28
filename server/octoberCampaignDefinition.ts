import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash, randomBytes } from "node:crypto";

export const OCTOBER_CAMPAIGN = {
  id: "october-2026-announcement",
  subject: "Team up or go solo — FayaFlex October Challenge",
  scheduledAt: new Date("2026-09-29T08:00:00.000Z"),
  expiresAt: new Date("2026-09-29T21:59:59.000Z"),
  origin: "https://ultimatefitnesschallenge.com",
} as const;

export function campaignEnabled(env: NodeJS.ProcessEnv = process.env) {
  return env.NODE_ENV === "production" && env.EMAIL_CAMPAIGNS_ENABLED === "true";
}

export function campaignWindow(now: Date, scheduled = OCTOBER_CAMPAIGN.scheduledAt, expires = OCTOBER_CAMPAIGN.expiresAt) {
  return now < scheduled ? "waiting" : now > expires ? "expired" : "due";
}

export class CampaignConfigurationError extends Error {}
export function assertCampaignConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.APP_URL !== OCTOBER_CAMPAIGN.origin) throw new CampaignConfigurationError("Email campaign requires APP_URL to match verified HTTPS origin");
  if (!env.ZOHO_EMAIL || !env.ZOHO_APP_PASSWORD) throw new CampaignConfigurationError("Email campaign SMTP credentials missing");
}

export function normalizedEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

export function makeUnsubscribeToken() {
  return randomBytes(32).toString("hex");
}
export function hashUnsubscribeToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export function validUnsubscribeToken(token: unknown): token is string {
  return typeof token === "string" && /^[a-f0-9]{64}$/.test(token);
}

const footer = 'DRAFT PREVIEW — not sent or scheduled.';
export function renderOctoberEmail(username: string, token: string) {
  const template = readFileSync(resolve(process.cwd(), "exports/fayaflex-october-email.html"), "utf8");
  if (template.split("{{username}}").length !== 2 || template.split(footer).length !== 2) {
    throw new Error("Approved October campaign template changed unexpectedly");
  }
  const url = `${OCTOBER_CAMPAIGN.origin}/api/email-campaigns/unsubscribe/${token}`;
  return {
    html: template.replace("{{username}}", escapeHtml(username)).replace(footer,
      `You received this announcement as a FayaFlex member. <a href="${url}" style="color:#166534">Unsubscribe from campaign emails</a>.`),
    text: `Hi ${username},

Team up or go solo for the FayaFlex October 14-Day Challenge, 1–14 October 2026. Register by the end of 6 October (SAST).

R2,000 team prize; R1,000 individual prize. The prizes unlock with at least 20 active members DURING THE 14 DAYS. Invite your friends to join FayaFlex, enter the challenge, and get active with you!

Join in 3 steps:
1. Open Challenges → Global challenges → October 14-Day Challenge.
2. Choose your team from the entry list, or select “Individual only” to join on your own.
3. Tap “Enter challenge” and check your entry confirmation.

Team members also compete individually. Each teammate needs to enter and select the team. Joining after 1 October? Eligible activity from the start still counts. Registration closes at midnight as 7 October begins (SAST).

Logging manually? Manual entries will be audited for accuracy. Please upload supporting evidence with your entry, such as a workout screenshot.

App Store: https://apps.apple.com/us/app/fayaflex/id6757204288
Google Play: https://play.google.com/store/apps/details?id=com.FayaFlex.App

Invite a friend. Build your team. Get moving.
The FayaFlex Team

Unsubscribe: ${url}`,
    url,
  };
}