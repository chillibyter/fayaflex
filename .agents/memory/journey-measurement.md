---
name: Journey measurement boundaries
description: Interpretation and privacy constraints for activation, auth and health journey analytics.
---

Treat website journey events as website evidence, not a census of native usage. Keep payloads categorical and exclude member identifiers, free-form errors, invitation codes and raw health measurements.

**Why:** The initial journey report had sparse custom events and incomplete native coverage. Missing events could reflect missing collection rather than abandonment. Provider-labelled events alone cannot establish native coverage.

**How to apply:** Verify collection in each shipped client before comparing conversion. Do not silently add another browser tracker. Separate native collection work from website instrumentation and test it on devices.

Do not interpret social-auth screen intent as a newly created account, empty iOS health reads as proof of denied permission, or acknowledged health uploads as newly discovered workouts.

**Why:** These client signals do not establish those underlying outcomes; using them as proxies would produce misleading funnels and recovery advice.

**How to apply:** Use conservative wording and confirmed API outcomes; preserve distinct failed, cancelled and no-data categories in future reporting.

Report sync transport success separately from source-data completeness.

**Why:** Member-supplied Apple Health evidence showed higher daily totals than FayaFlex even after a later sync updated the stored record. An acknowledged upload does not prove the native reader collected all daily activity.

**How to apply:** Do not use sync-completed counts as evidence of calorie accuracy. Label individual discrepancy investigations separately from population analytics and distinguish historical checks from fresh production queries.