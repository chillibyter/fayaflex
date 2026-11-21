---
name: Journey measurement boundaries
description: Interpretation and privacy constraints for activation, auth and health journey analytics.
---

Treat website journey events as website evidence, not a census of native usage. Keep payloads categorical and exclude member identifiers, free-form errors, invitation codes and raw health measurements.

The user approved adding PostHog alongside existing reporting for the Pulse rollout, with autocapture and session replay disabled and only categorical explicit events.

**Why:** The new design-system brief explicitly calls for verified event ingestion; this permission supersedes the earlier warning against silently adding another tracker, not the privacy constraints.

**How to apply:** Retain anonymous browser identity only, label verification traffic, and do not treat those funnels as member-level or native coverage. Validate browser project tokens before bundling; rejecting a personal API key only at runtime is too late to prevent exposure.

PostHog's bot filter rejects headless verification even with a normal user agent. Permit bots only on the isolated test browser's SDK instance for labelled smoke events, then restore filtering.

**Why:** A successful initialization and a resolved helper did not prove events had been captured. Verify the capture return and query stored events after ingestion, rather than relying on HTTP acceptance alone.

**Why:** The initial journey report had sparse custom events and incomplete native coverage. Missing events could reflect missing collection rather than abandonment. Provider-labelled events alone cannot establish native coverage.

**How to apply:** Verify collection in each shipped client before comparing conversion. Do not silently add another browser tracker. Separate native collection work from website instrumentation and test it on devices.

Do not interpret social-auth screen intent as a newly created account, empty iOS health reads as proof of denied permission, or acknowledged health uploads as newly discovered workouts.

**Why:** These client signals do not establish those underlying outcomes; using them as proxies would produce misleading funnels and recovery advice.

**How to apply:** Use conservative wording and confirmed API outcomes; preserve distinct failed, cancelled and no-data categories in future reporting.

Report sync transport success separately from source-data completeness.

**Why:** Member-supplied Apple Health evidence showed higher daily totals than FayaFlex even after a later sync updated the stored record. An acknowledged upload does not prove the native reader collected all daily activity.

**How to apply:** Do not use sync-completed counts as evidence of calorie accuracy. Label individual discrepancy investigations separately from population analytics and distinguish historical checks from fresh production queries.

Treat activation as positive recorded activity dated on or after signup, not merely connecting health or joining a team.

**Why:** The growth review exposed that setup actions were being treated as first value. Earlier activation events used a different definition and must not be blended with the meaningful-activity definition.

**How to apply:** Separate analytics cohorts by event definition. Keep connection and membership as intermediate milestones. Current mutable activity rows cannot prove exact historical first-value timing; describe that estimate conservatively until an immutable milestone ledger exists.

Keep server upload-attempt measurement separate from the queued native journey collection.

**Why:** A received HTTP request can be correlated without implying a source read occurred or adding a second native tracker. In-process logs can lose terminal events when a process exits.

**How to apply:** Use random per-request correlation, no member identifiers or health values, and never report transport logs as complete native sync success or as a durable event ledger.