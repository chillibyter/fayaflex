---
name: Feed auto-post backfill window
description: How/why synced device workouts get auto-posted to the feed — the 7-day window and backdated createdAt decision.
---

# Synced-workout feed auto-post window

`autoPostSyncedWorkouts` (server/routes.ts) creates one feed post per new device
workout from the health-sync `workouts[]` payload, deduped by the
`synced_workouts` ledger (unique userId+source+externalId).

## Decision: 7-day window + backdated post createdAt
- Only workouts whose `startedAt` is within the last **7 days** auto-post.
- Each post's `createdAt` is set to the workout's real start time
  (`createFeedPost` accepts `extras.createdAt`), clamped to `<= now`.

**Why (7 days, not 24h):** the original window was 24h, which silently dropped
any workout not synced same-day. Health syncs are not real-time — users open the
app every few days — so real workouts (incl. tester Kanjuo's) never reached the
feed. User explicitly approved widening to 7 days.

**Why backdate:** the feed is ordered `desc(feedPosts.createdAt)`. If a batch of
older backlog workouts posted with `createdAt = now`, they'd all pile at the TOP
as if they just happened (spam). Backdating slots them into chronological
position instead. User's explicit requirement was "don't spam the feed."

**Why clamp to now:** a device with a fast clock (future `startedAt`) would
otherwise pin a post permanently above everyone else's.

## How to apply / gotchas
- The sync/auto-post path sends NO push notifications, so backfilling does not
  blast teammates with alerts. If you add notifications there, reconsider the
  backfill volume.
- Residual product risk (not fixed): a first-time connect can still post up to
  ~100 workouts in one sync (schema caps `workouts[]` at 100), just spread
  chronologically. Add a per-sync cap or first-connect throttle if feed noise
  becomes a complaint.
- Daily aggregates (`activities[]`, steps/calories, no workoutType) do NOT
  auto-post — only discrete `workouts[]` sessions do. If a user's steps/calories
  sync but workouts don't appear, the device isn't sending `workouts[]` (a
  client/Health-Connect "Exercise" permission or plugin issue), not this path.
