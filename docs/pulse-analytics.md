# Pulse journey analytics

Task 4 adds an explicit-event PostHog collector alongside existing Umami reporting.
No automatic page views, autocapture, replay, surveys, feature-flag requests,
performance collection or exception capture are enabled. The SDK loads lazily
without blocking app startup. Failed analytics never block a member action.

## Configuration

- `VITE_POSTHOG_KEY`: PostHog **project token**, not a personal API key.
- `VITE_POSTHOG_HOST`: approved PostHog Cloud ingestion host (US or EU).
- Vite includes these values at build time. Rebuild/publish to apply production
  configuration changes. The project token is intentionally browser-visible.
- The connected PostHog private API is used for verification queries only, not
  for client event ingestion. Never ship its personal API key.

## Event contract

All events carry `schema_version=pulse_v1`, `environment`, and
`instrumentation_test`. Filter reports to production and
`instrumentation_test=false`.

| Event | Existing automatic coverage at this foundation step |
| --- | --- |
| `signup` | Confirmed password registration only; social login intent is not signup |
| `health_connect` | Existing confirmed `health_connected` events |
| `activity_logged` | Existing manual activity success events |
| `sync_success` | Existing acknowledged sync events; `outcome` separates data synced from no new data |
| `sync_fail` | Existing failed sync events with a categorical reason |
| `challenge_joined` | Confirmed global challenge entry only, not updates/withdrawals |
| `post_created` | Contract and ingestion verified; surface wiring remains later journey work |
| `reaction_added` | Feed emits on changed PUT only; see journey-quality.md for verification boundaries |
| `challenge_created` | Contract and ingestion verified; surface wiring remains later journey work |
| `stake_set` | Contract and ingestion verified; surface wiring remains later journey work |

Call `trackPulseEvent` after a confirmed outcome on later surfaces. Do not emit a
canonical event separately when the existing `trackEvent` bridge already does
so. Do not equate upload acknowledgement with accurate/comprehensive Health data.
Browser evidence does not verify a shipped iOS or Android binary.

## Privacy and interpretation

Only fixed categorical values in `pulse-events.ts` pass the allowlist.
Both caller properties and SDK-enriched properties are filtered. URLs, query
strings, referrers, account identifiers, free-form messages, names, emails,
calories, steps, coordinates and workout descriptions are excluded.
Person profiles and IP geolocation are disabled. PostHog still receives the
network request; this is not a claim that the network hides IP addresses.

An anonymous PostHog-generated browser identifier is retained in local storage.
It is not a member ID and cannot measure unique members across devices or
reliably separate shared-browser users. Existing first-party reports remain the
source for member-based metrics. Do not describe browser funnels as verified
member-level or native funnels.

## Verification

`sendPulseTestEvents(crypto.randomUUID())` is an explicit development-only
helper, never invoked on app startup. It sends one labelled event for each of
the ten names through the same SDK and privacy filter. Verify ingestion using
the connected PostHog project's query API, filtered by the returned run ID:

```sql
SELECT event, count()
FROM events
WHERE properties.verification_run = '<test-run-id>'
  AND properties.instrumentation_test = true
GROUP BY event
ORDER BY event
```

Unit tests: `npx tsx --test client/src/lib/pulse-events.test.ts client/src/lib/analytics.test.ts`

Headless browsers are rejected by PostHog's bot filter, even with a normal user
agent. For an explicitly labelled automated smoke test only, temporarily set
`opt_out_useragent_filter: true` on that isolated browser's SDK instance and
restore it afterwards. Keep the application's default bot filtering enabled.
Allow ingestion time before querying; HTTP 200 alone is not proof of storage.
