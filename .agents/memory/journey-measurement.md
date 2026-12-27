---
name: Journey measurement boundaries
description: Interpretation and privacy constraints for activation, auth and health journey analytics.
---

Treat website journey events as website evidence, not a census of native usage. Keep payloads categorical and exclude member identifiers, free-form errors, invitation codes and raw health measurements.

The user approved five weekly KPIs: 24-hour activation, team participation, weekly active members, sync acknowledgement rate and distinct challenge entrants, comparing the last two complete Monday–Sunday SAST weeks.

**Why:** The brief named five KPIs but specified only two. The user accepted clear estimates and unavailable values rather than mixing anonymous analytics with member identities.

**How to apply:** Use positive recorded calories/steps for activity, separate no-data sync acknowledgements, and do not infer historical team participation from current membership or automatic posts.

The user confirmed the brief's ten event families as the instrumentation checklist, in lieu of a separate measurement rubric. Verify source outcomes first, then compiled-build payloads as a separately approved part.

**Why:** Existing browser journey helpers can filter to older event prefixes; checking those filtered arrays cannot establish delivery of newly named Pulse events.

**How to apply:** Inspect the full capture stream for the requested event family. Keep source-call assertions distinct from SDK transport and stored ingestion evidence.

The user approved adding PostHog alongside existing reporting for the Pulse rollout, with autocapture and session replay disabled and only categorical explicit events.

**Why:** The new design-system brief explicitly calls for verified event ingestion; this permission supersedes the earlier warning against silently adding another tracker, not the privacy constraints.

**How to apply:** Retain anonymous browser identity only, label verification traffic, and do not treat those funnels as member-level or native coverage. Validate browser project tokens before bundling; rejecting a personal API key only at runtime is too late to prevent exposure.

PostHog's bot filter rejects headless verification even with a normal user agent. Permit bots only on the isolated test browser's SDK instance for labelled smoke events, then restore filtering.

**Why:** A successful initialization and a resolved helper did not prove events had been captured. Verify the capture return and query stored events after ingestion, rather than relying on HTTP acceptance alone.

Use the exact app-loaded SDK instance for smoke tests and check the installed SDK's configuration API rather than assuming a getter exists. Allow for ingestion delay before querying once more.

**Why:** SDK API differences and delayed event indexing can otherwise make working capture appear broken; do not change production filtering to accommodate test tooling.

For compiled-build verification, use a synthetic project token and intercept all external browser traffic. Reapply test-only SDK bot/batching settings after reload, and wait for confirmed callbacks before deliberate test navigation.

**Why:** Reload creates a fresh SDK singleton with production bot filtering restored; otherwise headless tests can observe an application event but no outbound request. A mock server receiving a write also precedes the UI success callback.

**How to apply:** Keep verification entries out of the normal build. Captured SDK requests prove construction and attempted transport, not live PostHog ingestion or delivery after a real browser closes.

**Why:** The initial journey report had sparse custom events and incomplete native coverage. Missing events could reflect missing collection rather than abandonment. Provider-labelled events alone cannot establish native coverage.

**How to apply:** Verify collection in each shipped client before comparing conversion. Do not silently add another browser tracker. Separate native collection work from website instrumentation and test it on devices.

Do not interpret social-auth screen intent as a newly created account, empty iOS health reads as proof of denied permission, or acknowledged health uploads as newly discovered workouts.

**Why:** These client signals do not establish those underlying outcomes; using them as proxies would produce misleading funnels and recovery advice.

**How to apply:** Use conservative wording and confirmed API outcomes; preserve distinct failed, cancelled and no-data categories in future reporting.

Report sync transport success separately from source-data completeness.

**Why:** Member-supplied Apple Health evidence showed higher daily totals than FayaFlex even after a later sync updated the stored record. An acknowledged upload does not prove the native reader collected all daily activity.

**How to apply:** Do not use sync-completed counts as evidence of calorie accuracy. Label individual discrepancy investigations separately from population analytics and distinguish historical checks from fresh production queries.

Treat connection timestamps as connection metadata, not proof of a successful health sync. The home sync indicator only confirms outcomes observed for the current account and provider in the current session.

**Why:** Connecting a source can initialize its timestamp before a verified health read. Reusing that timestamp as a green success signal would hide unknown or incomplete data.

**How to apply:** Keep no-data, failed, interrupted and acknowledged outcomes distinct; a successful provider must not conceal another provider's failed attempt. Clear transient outcomes on account changes.

Treat activation as positive recorded activity dated on or after signup, not merely connecting health or joining a team.

**Why:** The growth review exposed that setup actions were being treated as first value. Earlier activation events used a different definition and must not be blended with the meaningful-activity definition.

**How to apply:** Separate analytics cohorts by event definition. Keep connection and membership as intermediate milestones. Current mutable activity rows cannot prove exact historical first-value timing; describe that estimate conservatively until an immutable milestone ledger exists.

Keep server upload-attempt measurement separate from the queued native journey collection.

**Why:** A received HTTP request can be correlated without implying a source read occurred or adding a second native tracker. In-process logs can lose terminal events when a process exits.

**How to apply:** Use random per-request correlation, no member identifiers or health values, and never report transport logs as complete native sync success or as a durable event ledger.

The owner activation report is an anonymous-browser event cohort, not the member activation metric. Compare a mature 30-day password-signup cohort with 24-hour outcomes; show manual logging as an alternative to the connected path.

**Why:** Health connection is optional for manual logging; current Pulse signup coverage is password-only and a successful manual save need not be positive first-value activity. Conflating these definitions would overstate coverage.

**How to apply:** Query production, non-test Pulse events through the server-side connector. Do not expose identities, silently join accounts, replace missing analytics with database estimates, or present an empty observed cohort as zero users.
The user asked for a re-permission prompt when access is revoked. On Android it fires on a confirmed missing Health Connect permission; on iPhone only after a full 7-day read returns nothing, worded as "usually means access was turned off".

**Why:** iOS hides read-permission status, and an empty today (early morning) is normal; a week of nothing on a phone that counts steps is the strongest available hint.

**How to apply:** Keep automatic prompts snoozed for a day after "Not now"; member-started syncs always prompt. Do not treat the iOS prompt as a denial metric.

Android notification permission: a first refusal may surface as a transition from prompt to prompt-with-rationale, not denied.

**Why:** Capacitor caches the Android rationale flag after refusal; its callback reads back that state. An unchanged rationale can mean dismissal. A first dismissal can be indistinguishable from denial.

**How to apply:** Test the full state sequence, not just terminal results, and distinguish plugin simulations from physical-device evidence.
