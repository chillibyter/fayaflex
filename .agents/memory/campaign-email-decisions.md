---
name: Challenge announcement email consent and delivery
description: Scope of the approved September announcement, hosting choice, and safe SMTP delivery semantics.
---
The owner confirmed on 2026-09-28 that all registered FayaFlex members had agreed to receive challenge announcement emails, and authorized the October challenge announcement for 2026-09-29 at 10:00 Africa/Johannesburg. This confirmation is scoped to this campaign, not blanket consent for unrelated future marketing. No October reminder send was authorized.

**Why:** The existing account model did not record email-marketing consent; the audience and consent were explicitly confirmed before scheduling.

**How to apply:** Use actual account usernames for personalization, honor unsubscribe suppression, and do not infer consent for future campaigns from this approval.

The owner approved changing the app to Reserved VM hosting and agreed to republish after being told it changes hosting costs.

**Why:** Autoscale may stop when idle and cannot reliably execute an in-process scheduled send at the requested time.

**How to apply:** Keep the scheduling worker production-only and distinguish a prepared schedule from an activated, published schedule. Do not claim live scheduling based only on development setup.

Treat uncertain SMTP outcomes as requiring review, not as automatically retryable.

**Why:** SMTP can accept an email immediately before a connection/process failure; retrying an ambiguous attempt can send duplicates. SMTP acceptance also does not prove inbox delivery.

**How to apply:** Preserve delivery state across restarts, avoid resending accepted or uncertain attempts, and report accepted versus delivered accurately.

Do not infer historical Zoho failure reasons from a generic numeric SMTP response or from a later report that the account was blocked.

**Why:** Earlier original-send exceptions discarded provider details; a generic 550 or 421 has several possible causes. A later account-unblocking confirmation does not establish the reason for each historical attempt.

**How to apply:** Leave historical explanations unknown when evidence is missing. Diagnostic categories explain a failure but must never expand consent or retry eligibility.

On 2026-09-29, the owner explicitly authorized one retry of the uncertain October announcement emails after being warned that duplicates are possible. This is an exception for that email batch only, not permission for automatic retries or push retries.

**Why:** The owner chose to accept the duplicate-delivery risk. Missing messages in a sender's Sent folder do not establish that SMTP delivery failed.

**How to apply:** Preserve original outcomes and record the explicitly authorized retry separately. Never extend this approval to subsequent uncertain attempts or other campaigns.

On 2026-09-29, the owner subsequently confirmed that Zoho outgoing mail was unblocked and authorized recovery of the stopped retry batch.

**Why:** This separately approved recovery follows a provider rejection, not evidence that all uncertain SMTP attempts are safe to resend.

**How to apply:** Limit that recovery approval to never-attempted stopped recipients and definitive provider rejections. Retain prior attempts; do not interpret it as permission to resend accepted or genuinely ambiguous attempts.

The owner also authorized an app push announcement at the same 2026-09-29 10:00 SAST time, inviting teams and individuals to join the challenge.

**Why:** This is a separate explicitly approved notification channel; email consent alone was not treated as permission to schedule push.

**How to apply:** Target registered native devices, respect notification preferences, and link to the verified published October challenge. Do not interpret download counts as reachable push recipients.

The owner explicitly requested excluding Apple private-relay recipients and accounts containing “test” from campaign emails, including existing retries, on 2026-09-29.

**Why:** This is an owner-selected audience restriction, not evidence that Apple relay addresses are inherently invalid. The owner chose broad substring matching rather than an explicit test-account list.

**How to apply:** Keep this restriction scoped to campaign mail; do not disable login or password-reset mail for those members. Address-format validation does not establish mailbox existence, and audience filtering does not resolve a provider sending restriction or authorize restarting a stopped batch.
