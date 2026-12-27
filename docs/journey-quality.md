# Permission and reaction counts · 27 December 2026

Published website analytics through 17:41:04 SAST (partial December): 2,278 permission answers / 42 anonymous visitors, 45 additions / 12 visitors, no removals observed. A categorical breakdown showed 2,088 Android and 190 iOS labels, 2,273 false and 5 true values. These are not confirmed unique decisions or device coverage. Reaction additions had 21 item-type labels and 24 location labels. Neither halving those totals nor rewriting history is justified.

Run `journey-quality.sql` for the baseline. After publishing, set both UTC bounds to the first two complete Monday–Sunday SAST weeks after rollout (Sunday 22:00 UTC inclusive to Sunday 22:00 two weeks later exclusive). Compare corresponding weeks and events per observed visitor, not summed visitors. Exclude flagged tests/owners; unmarked activity can remain. Absence of rows is not proof of zero activity. Keep new web permission events separate from the historical mobile labels by filtering event IDs to `event_data` with `data_key='platform'` and each `string_value` separately. Do not combine website counts with Pulse.

| Complete SAST week | Permission events / visitors | Reaction adds / visitors | Post-release comparison |
|---|---:|---:|---|
| 7–13 Dec | 236 / 14 | 4 / 2 | Not yet available |
| 14–20 Dec | 1,606 / 19 | 22 / 3 | Not yet available |

## Controlled checks

`TEAM_FEED_DB_TEST=1 node --import tsx --test server/teamFeed.test.ts client/src/tests/journey-quality.test.ts client/src/lib/pulse-events.test.ts` (development only; temporary PostgreSQL fixtures). Bundled source with controlled bridges, no live sends. Before: four cached-denial checks produced four events on each simulated platform; one like produced two website events. After:

- iOS simulation: cached denial 0, answerable prompt to denial 1, later grant 1, registration retry 0 extra.
- Android simulation: cached denial 0, prompt to rationale 1 refusal, unchanged rationale 0, rationale to denial 1, later grant 1, registration retry 0 extra. Android below 13 can return a pre-existing grant; this is not an answer.
- Web: default to terminal result only. Web dismissals, errors, cached grants/denials and settings observations are not decisions. Android can report a first refusal as prompt-with-rationale and may report first-dialog dismissal as denied. This last limitation is inferred from Capacitor, not device-tested. Request outcomes are proxies, not proof a system dialog displayed.
- Feed: an actual insert or switch emits one website addition and one Pulse addition. A deletion emits one website removal only. Failure, mismatched response and unchanged retries contribute none. A lost successful response can undercount; older servers lacking the changed flag do not certify changes. No time-based suppression of real later actions.

## Physical verification outstanding

The established native journey work is waiting for input. On **each** signed test build (iOS and Android 13+ separately), use isolated test accounts and the approved non-production capture path. Record build, OS, prompt outcome, two resumes, registration retry, add/remove/re-add and failed PUT. Compare local dispatch to stored test events per destination, using the tagged development verification procedure in `pulse-analytics.md` where supported. Never mix verification traffic with production counts. Check website tracker availability rather than assuming it exists inside Capacitor. No signed device run, compiled browser transport rerun or stored post-fix ingestion is claimed here.
