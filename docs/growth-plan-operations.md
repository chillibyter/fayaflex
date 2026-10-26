# FayaFlex 90-day execution guide

## Implemented foundation
- Owner-only Growth Review: Global Challenges → Growth Review.
- Meaningful activity onboarding: positive activity on/after signup, not merely a connection or team membership.
- Team-participation nudge for members without an active teammate.
- Owner-excluded activity, social and team metrics; campaign delivery state review.
- Correlated server sync transport logs. `sync_transport_started` and `sync_transport_finished` share a generated attempt ID. `X-Sync-Attempt-Id` is available for support. They describe HTTP requests, not device reads. Process termination can leave unmatched starts; logs are not a durable analytics ledger.
- SAST sync acceptance boundary: local midnight no longer rejects today's South African date as UTC-future.
- Removed unsupported “thousands” claim from the website.

## Not completed by publishing these changes
These require external access, consented participants, or time. Do not mark them complete from a checklist or dashboard view.

### Days 1–7: store and transport review
1. In Google Play Console, inventory every production network destination including SDKs, map tiles, uploads and email integrations. Verify transport on real devices; the website's HTTPS alone is insufficient.
2. Correct “Data isn't encrypted” only if the full inventory demonstrates encryption in transit. Otherwise repair the insecure paths first.
3. Replace Apple’s “Join thousands” with “Build healthy habits with your team.” Update Android copy to describe the actual Health Connect integration.
4. Review age ratings and data-safety answers against precise location/route sharing and health data. Do not blindly make the platform ratings identical.
5. Check store screenshots match the published build, not only workspace previews.

### Days 1–14: device reconciliation protocol
Use consented test accounts on iOS and Android; keep personal health evidence out of public reports.
For each case, record app/build, provider, local date/timezone, source active-energy/steps, submitted totals, persisted totals after exclusions, and leaderboard totals.
Cases: ordinary daily upload; 00:00–02:00 SAST; late-arriving source updates; repeated identical upload; third-party health data; denied access; empty source; interrupted request; manual source; multiple providers; source/day correction followed by re-sync; route privacy.
An acknowledged request is not a passed reconciliation. Investigate discrepancies before prize finalisation. Do not add overlapping source totals or delete correction history.

### Days 15–30: team pilot
Recruit five single-member teams voluntarily. Use existing invites and record consent outside member-visible public content.
Measure accepted invites and at least two positive-activity contributors per team, not invitations sent.
No automatic bulk reminders or email retries. Reconcile uncertain SMTP results with the provider before sending again.

### Days 31–60: retention
Native journey measurement is already queued; do not build a second tracking system.
Verify collection on shipped iOS/Android builds before calculating app-open D7/D30.
Use stable, privacy-reviewed identity with explicit test/owner exclusion, eligible cohort denominators and complete observation windows.
The Growth Review's activity continuity is not app retention. Its first-24h value proxy can undercount when existing activity rows are updated; replace with a durable milestone ledger before using for acquisition decisions.
Proposed target, not a forecast: 28 weekly contributors for four complete weeks.

### Days 61–90: controlled partner campaign
Select one gym/workplace partner and obtain an agreed budget and prize rules.
Before launch, approve campaign copy, consent scope, attribution and send list. No paid spend or bulk messaging is authorised merely by this guide.
Compare first-value activation, verified activity, app-open retention, support load and cost per activated member.
Do not calculate profit or ROI until actual receipts, ad spend, prize payments and operating costs are recorded.

## Review cadence
Weekly: owner opens Growth Review, checks data freshness/limitations, compares complete weeks, reviews teams needing participation and uncertain delivery counts.
Monthly: reconcile source accuracy, challenge results and actual payouts; review store feedback and crash-console metrics.

## Release checks
Run focused unit tests, `npx tsx scripts/check-growth-review.ts`, build and authenticated route tests. Publish only after checks pass.
Production reads must remain read-only. This release adds no database schema and performs no migrations, sends, or payout actions.
