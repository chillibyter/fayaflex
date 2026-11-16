// Fixed copy only: provider text must never cross the persistence/API boundary.
export const smtpGuidance = {
  sending_blocked: {
    label: "Sending blocked",
    nextStep: "Check outgoing-mail restrictions in Zoho and ask Zoho support to unblock sending before authorizing any eligible recovery.",
  },
  rate_limited: {
    label: "Rate limited",
    nextStep: "Check Zoho sending limits and wait for the limit to reset before authorizing any eligible recovery.",
  },
  authentication_failed: {
    label: "Authentication failed",
    nextStep: "Check the Zoho account and app-password configuration in Secrets before authorizing any eligible recovery.",
  },
  recipient_rejected: {
    label: "Recipient rejected",
    nextStep: "Review the recipient account and suppression status privately before considering another send.",
  },
  network_timeout: {
    label: "Network timeout",
    nextStep: "Check mail-server connectivity and review provider records. The message may already have been accepted; do not resend automatically.",
  },
  unknown: {
    label: "Unknown mail-server outcome",
    nextStep: "Review Zoho mail logs privately to establish what happened. The message may already have been accepted; do not resend automatically.",
  },
} as const;

export type SmtpCategory = keyof typeof smtpGuidance;

export function normalizeSmtpCategory(value: unknown): SmtpCategory {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(smtpGuidance, value)
    ? value as SmtpCategory : "unknown";
}

export function campaignErrorGuidance(code: unknown): string {
  switch (code) {
    case "CAMPAIGN_CONFIG_INVALID": return "Campaign configuration is invalid. Check the approved sending configuration before continuing.";
    case "CAMPAIGN_PRE_SEND_FAILURE": return "Email preparation failed before sending. Check the email assets and sending configuration.";
    case "CAMPAIGN_POLL_ERROR": return "Campaign processing failed. Check service health and review existing outcomes before continuing.";
    default: return "Campaign processing needs review. Check service health and Zoho records privately before continuing.";
  }
}