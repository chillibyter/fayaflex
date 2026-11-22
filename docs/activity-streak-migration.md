# Activity streak definition and historical rollout

Both profile statistics endpoints recalculate streaks from the full existing
activity history. There is no persisted `currentStreak` counter to backfill.
Publishing this implementation therefore applies the new definition to old and
new activity on the next statistics request; no SQL migration or data rewrite
is required.

## Definition

- One qualifying recorded activity makes a day active: a named workout or a
  positive finite calorie, step, duration or distance measurement.
- Empty sync rows do not count. Multiple rows on the same date count once.
- Dates are activity calendar dates, not upload dates. Invalid and future dates
  are ignored.
- Today is determined in `Africa/Johannesburg` (SAST), independent of the server
  or browser timezone.
- A run ending yesterday is still current until today ends. Otherwise a missed
  calendar day resets the current count.
- Late syncs and corrections recalculate the entire history on the next read.

## Preserved data

Activities, feed posts, competition scores and existing earned badges are not
rewritten or deleted. Future streak badge checks use the longest run under the
same definition. Previously awarded badge metadata remains the historical
award record, not the current streak counter.

## Verification

`npx tsx --test shared/activity-streak.test.ts`

Tests cover deduplication, blank reads, future dates, invalid dates, SAST midnight,
leap days, year boundaries, backfilled history and corrected measurements.
The profile explanation is covered by `tests/e2e/activity-streak.spec.ts`.
