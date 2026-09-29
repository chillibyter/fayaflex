import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { sql, type SQL } from "drizzle-orm";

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

// Keep the snapshot SQL and the checks on persisted rows in sync. This
// intentionally accepts ordinary dot-atom addresses only; unusual or malformed
// addresses are safer to omit from a bulk announcement.
const emailPattern = "^[a-z0-9!#$%&'*+/=?^_`{|}~-]+([.][a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z]([a-z0-9-]{0,61}[a-z0-9])?$";
const reservedDomainPattern = "(^|[.])(example|test|invalid|localhost|example[.](com|org|net))$";
const emailRegex = new RegExp(emailPattern);
const reservedDomainRegex = new RegExp(reservedDomainPattern);

export function eligibleOctoberRecipient(email: string, username: string) {
  const address = email.trim().toLowerCase();
  if (address.length > 254 || address.indexOf("@") > 64 || !emailRegex.test(address) ||
      address.includes("test") || username.toLowerCase().includes("test")) return false;
  const domain = address.slice(address.lastIndexOf("@") + 1);
  return domain !== "privaterelay.appleid.com" && !reservedDomainRegex.test(domain);
}

export function eligibleOctoberRecipientSql(email: SQL, username: SQL) {
  const address = sql`lower(btrim(${email}))`;
  return sql`${address} ~ ${emailPattern} AND length(${address}) <= 254
    AND length(split_part(${address}, '@', 1)) <= 64
    AND position('test' in ${address}) = 0 AND position('test' in lower(${username})) = 0
    AND split_part(${address}, '@', 2) <> 'privaterelay.appleid.com'
    AND split_part(${address}, '@', 2) !~ ${reservedDomainPattern}`;
}

// Shared by the owner count and the confirmed recovery operation so the
// displayed eligible count cannot include recipients the backend would skip.
export function recoveryEligible(row: {
  retry: { status: string; errorCode: string | null; smtpResponseCode: number | null;
    claimedAt: Date | null; tokenHash: string | null };
  delivery: { status: string; email: string; username: string };
  account: { email: string; username: string } | null;
  unsubscribe: { email: string } | null;
}) {
  const { retry, delivery, account, unsubscribe } = row;
  return delivery.status === "uncertain" && !unsubscribe && !!account &&
    normalizedEmail(account.email) === delivery.email &&
    eligibleOctoberRecipient(delivery.email, delivery.username) &&
    eligibleOctoberRecipient(account.email, account.username) && (
      (retry.status === "blocked" && retry.errorCode === "SMTP_BATCH_STOPPED" &&
        retry.claimedAt === null && retry.tokenHash === null) ||
      (retry.status === "uncertain" && ["SMTP_EMESSAGE", "SMTP_EENVELOPE"].includes(retry.errorCode ?? "") &&
        retry.smtpResponseCode !== null && retry.smtpResponseCode >= 500 && retry.smtpResponseCode <= 599)
    );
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