import type { SmtpCategory } from "../shared/campaignSmtp";

// Never persist arbitrary error.code values, even if they look like identifiers:
// a credential can also consist entirely of uppercase letters.
const allowedCodes = new Set([
  "EAUTH", "EENVELOPE", "EMESSAGE", "ETIMEDOUT", "ESOCKET",
  "ECONNECTION", "ECONNRESET", "ECONNREFUSED", "EDNS", "ETLS", "EPROTOCOL",
]);

export function safeSmtpDiagnostic(error: unknown): {
  code: string; responseCode: number | null; category: SmtpCategory;
} {
  const value = error && typeof error === "object"
    ? error as { code?: unknown; responseCode?: unknown; response?: unknown; message?: unknown }
    : {};
  const code = typeof value.code === "string" && allowedCodes.has(value.code)
    ? `SMTP_${value.code}` : "SMTP_FAILURE";
  const responseCode = typeof value.responseCode === "number" &&
    Number.isInteger(value.responseCode) && value.responseCode >= 400 && value.responseCode <= 599
    ? value.responseCode : null;
  // Inspect bounded text in memory only. Return exclusively fixed identifiers.
  const text = [value.response, value.message]
    .filter((part): part is string => typeof part === "string")
    .map(part => part.slice(0, 8192)).join(" ").toLowerCase();
  let category: SmtpCategory = "unknown";
  if (/outgoing.{0,40}(block|disabl|suspend)|sending.{0,40}(block|disabl|suspend)|account.{0,40}(block|disabl|suspend)|blocked.{0,40}(sending|outgoing)/.test(text)) {
    category = "sending_blocked";
  } else if (/rate.?limit|too many (messages|emails|requests|connections)|sending (limit|quota)|daily.{0,20}(limit|quota)|quota.{0,20}exceed/.test(text)) {
    category = "rate_limited";
  } else if (code === "SMTP_EAUTH" || responseCode === 535 ||
      /authentication (failed|required)|invalid (credentials|password)|authenticat.{0,20}unsuccessful/.test(text)) {
    category = "authentication_failed";
  } else if (code === "SMTP_ETIMEDOUT" || /\btimed? ?out\b/.test(text)) {
    category = "network_timeout";
  } else if (/recipient.{0,40}(reject|invalid|unknown|not found)|user unknown|no such (user|mailbox)|mailbox (unavailable|not found|does not exist)|invalid recipient/.test(text)) {
    category = "recipient_rejected";
  }
  // A generic 421/450/550 is deliberately not enough to infer a reason.
  // Categories describe the reason, never whether an attempt is safe to retry.
  return { code, responseCode, category };
}