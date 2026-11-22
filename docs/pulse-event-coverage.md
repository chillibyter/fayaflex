# Pulse event coverage — Tasks 30A and 30B

The approved checklist is the ten event families in the implementation brief.
Source/outcome coverage and compiled-build transport verification are complete.
**Live PostHog ingestion and the published/native releases were not tested.**

| Family | Confirmed outcome / meaning | Boundaries |
| --- | --- | --- |
| signup | Successful password registration | Login and social sign-in intent are not new-account evidence |
| health_connect | Provider connection confirmed | Not proof of activity or complete health permissions |
| activity_logged | Successful manual save from supported logging forms | Not every save is meaningful first activity; synced activity is not separately inferred |
| post_created | Successful feed post creation | Failed submissions and drafts are not posts |
| reaction_added | Confirmed addition/switch | Optimistic UI and removals do not emit additions |
| sync_success | Acknowledged sync result | Preserve `data_synced` versus `no_new_data`; neither proves calorie accuracy |
| sync_fail | Failed sync attempt with categorical reason | No raw error details; automatic reports are throttled |
| challenge_created | Owner successfully saves a new global challenge draft | Not publication, editing, entry or finalization |
| challenge_joined | Confirmed new global-challenge entry | Existing entries, retries that fail and entry edits are not new joins |
| stake_set | Successfully created team stake, including an inter-team invitation | Not acceptance, joining, template selection, or payment |

Creation events carry only fixed categorical location/role values. Challenge
titles, stake descriptions, amounts, member IDs and health values are excluded.
The shared PostHog envelope allowlists categories and removes SDK URL/referrer
and person properties. Anonymous browser identity remains; there is no
member-level or physical-device coverage claim.

## Repeatable checks

```sh
npx tsx --test client/src/lib/pulse-events.test.ts client/src/lib/analytics.test.ts client/src/lib/health-journey.test.ts client/src/lib/health-journey-flows.test.ts
PLAYWRIGHT_BASE_URL="https://$REPLIT_DEV_DOMAIN" npx playwright test -c tests/instrumentation/coverage.config.ts
```

Browser scenarios use synthetic accounts and intercepted application APIs.
Task 30A observes application analytics calls. Task 30B inspects the final SDK
requests from a Vite production build. A synthetic project token replaces the
real token, and every external browser request is intercepted. These test
events do not enter real reports.

## Production-build verification

```sh
npx vite build --config tests/instrumentation/production.vite.config.ts
npx playwright test -c tests/instrumentation/production.config.ts
```

The test build lives in `/tmp/pulse-production-verification`, separate from the
normal publishable build. Playwright starts and stops its static server; no
production backend or database is used. The test-only probe is a separate
Rollup entry, not imported by the normal application or included in its build.

Thirteen scenarios cover:

- All ten families through the real compiled analytics adapter and PostHog SDK,
  with exact event counts, production labels, allowlisted dimensions and no
  SDK-added personal, URL or referrer properties.
- Compiled UI outcomes: signup, manual save/retry, global challenge creation
  and entry/retry, stake creation, sharing/retry and confirmed reactions.
  Their outgoing SDK requests are checked too, not just the old analytics calls.
- The compiled device screen's Garmin connection callback and failed,
  data-synced and no-new-data sync outcomes, using simulated backend responses.
  No live Garmin account, wearable or native permission dialog is exercised.
- Unapproved SDK events are dropped, development-only smoke calls are blocked,
  and production telemetry cannot be relabelled by caller-supplied test flags.

The probe changes bot filtering, batching and compression **only on the SDK
instance inside the isolated test browser**. Those settings are reapplied after
reloads. Production SDK defaults remain unchanged. Tests synchronize confirmed
callbacks and transport before deliberate reloads; this is not proof of delivery
when a real browser closes, loses connectivity or blocks analytics.

The synthetic token verifies payload construction, not the published project's
credentials, region, ingestion, retention or dashboards. Anonymous browser
identity is not a member-level journey, social sign-in is not verified signup,
and transport success does not establish calorie accuracy. Light/dark challenge
screens are exercised by the reused UI scenario.
