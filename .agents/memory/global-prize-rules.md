---
name: Global prize challenge decisions
description: Owner access and fair team scoring choices for owner-funded global challenges.
---
Team prize scoring uses average calories per registered challenge entrant, including zero scorers; individual scoring uses total eligible calories. Entry and team selection normally close before the challenge starts.

**Why:** The owner explicitly chose average calories per member over team totals to avoid favouring larger teams. Frozen opt-in entries prevent mid-competition membership changes from manipulating the denominator.

**How to apply:** Keep the registration denominator visible in challenge rules. Do not switch to total team calories or dynamic team membership without agreement.

The October 2026 campaign is an explicitly approved exception: keep the activity window at 1–14 October and allow registration through 6 October inclusive, closing at 00:00 on 7 October SAST.

**Why:** On 2026-09-28, the owner explicitly chose late registration rather than moving the challenge start. This supersedes the start-date entry freeze for this campaign only.

**How to apply:** Keep campaign emails and app behavior aligned. The registration cutoff also freezes withdrawals/team choice and the team scoring denominator. Preserve full-window eligible scoring for late entrants; do not generalize the exception to other challenges.

Platform ownership must be assigned to a confirmed account out-of-band, never inferred from a test-email recipient or team ownership.

**Why:** The existing application had only team ownership, not platform-owner authorization; a recipient address is not evidence of account ownership.

**How to apply:** Confirm the intended account before granting platform permissions. Keep payouts manual unless a separate payment workflow is explicitly authorized.

Do not infer an activity-frequency requirement from the October prize condition, “at least 20 active members during the 14 days.”

**Why:** The owner supplied that threshold but did not define “active” or require activity on every day. The email-copy request also calls for evidence uploads and manual-entry accuracy audits, not automatic approval of those entries.

**How to apply:** Confirm the operational definition of an active member before implementing automated prize eligibility. Do not add per-team minimums, daily participation requirements, or claim an automated audit exists.

Resolve privileged accounts independently in development and production.

**Why:** The same confirmed owner login has different account IDs in the two databases. A development role grant does not provision production access.

**How to apply:** Verify the target account in the intended environment and use environment-specific server configuration or an explicit role grant. Never copy an account ID from development into production authorization without checking it.