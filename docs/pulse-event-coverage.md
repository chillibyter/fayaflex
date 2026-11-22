# Pulse event coverage — Task 30A

The approved checklist is the ten event families in the implementation brief.
This is source/outcome coverage, **not yet production-build transport or live
PostHog ingestion verification**. Those checks belong to Task 30B.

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
Task 30A observes the application analytics calls; Task 30B must separately
verify the final PostHog envelope from compiled assets with analytics requests
intercepted, so synthetic production-mode events do not enter real reports.
Do not weaken production bot filtering or expose a production smoke-test hook.
