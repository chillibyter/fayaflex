import test from "node:test";
import assert from "node:assert/strict";
import { safeSmtpDiagnostic } from "./campaignSmtpDiagnostic";
import { normalizeSmtpCategory, smtpGuidance } from "../shared/campaignSmtp";

test("classifies mocked Zoho failures without retaining provider text", () => {
  const cases = [
    [{ code: "EMESSAGE", responseCode: 550, response: "5.7.1 Email sending blocked" }, "sending_blocked"],
    [{ response: "Outgoing mail has been disabled" }, "sending_blocked"],
    [{ code: "EAUTH", response: "Account blocked" }, "sending_blocked"],
    [{ responseCode: 451, response: "Daily sending quota exceeded" }, "rate_limited"],
    [{ response: "Too many messages" }, "rate_limited"],
    [{ code: "EAUTH", responseCode: 535, response: "Invalid credentials" }, "authentication_failed"],
    [{ code: "EENVELOPE", responseCode: 550, response: "Recipient rejected" }, "recipient_rejected"],
    [{ code: "ETIMEDOUT", message: "Connection timeout" }, "network_timeout"],
    [{ responseCode: 550, response: "Unrecognized provider policy" }, "unknown"],
    [{ responseCode: 421 }, "unknown"],
    [null, "unknown"], ["raw sensitive error", "unknown"], [{}, "unknown"],
  ] as const;
  for (const [error, category] of cases) {
    assert.equal(safeSmtpDiagnostic(error).category, category);
  }
});

test("redacts addresses, credentials, arbitrary codes and unknown responses", () => {
  for (const code of ["PRIVATEPASSWORD", "recipient@example.invalid", "EAUTH"]) {
    const result = safeSmtpDiagnostic({
      code, responseCode: 550,
      response: "Email sending blocked for recipient@example.invalid password=PRIVATEPASSWORD",
      message: "smtp://user:PRIVATEPASSWORD@host", stack: "secret stack", command: "AUTH PRIVATEPASSWORD",
    });
    assert.deepEqual(Object.keys(result).sort(), ["category", "code", "responseCode"]);
    assert.equal(result.code, code === "EAUTH" ? "SMTP_EAUTH" : "SMTP_FAILURE");
    assert.doesNotMatch(JSON.stringify(result), /PRIVATEPASSWORD|example|smtp:\/\/|secret stack/);
  }
  assert.deepEqual(safeSmtpDiagnostic({ response: "private unknown response", responseCode: "550" }),
    { code: "SMTP_FAILURE", responseCode: null, category: "unknown" });
  for (const responseCode of [NaN, Infinity, 550.5, 399, 600]) {
    assert.equal(safeSmtpDiagnostic({ responseCode }).responseCode, null);
  }
});

test("UI categories cannot echo provider content and all have next steps", () => {
  for (const value of ["__proto__", "constructor", "PRIVATEPASSWORD", null, {}, "sending_blocked"]) {
    const category = normalizeSmtpCategory(value);
    assert.equal(category, value === "sending_blocked" ? value : "unknown");
    assert.ok(smtpGuidance[category].nextStep);
  }
});