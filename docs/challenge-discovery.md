# Challenge discovery · website measurement

The 27 December deck (11:48 SAST) reported 14 starts from 222 viewing visits (6.3%), ordered within 30 minutes. That historical denominator includes traffic not in the participant-only definition below. Do not present a change of denominator as growth.

## Before changes

At 17:35 SAST, 1–27 December 2026 (partial), the new participant filter on existing website events found 165 viewing visits, 5 list and 164 detail, with 141 including an already-entered view. 14 started within 30 minutes and 14 reached success (8.5% of viewing visits). Separately, 14 of 21 visits with an open, not-entered detail subsequently started (66.7%). Source and deliberate standings were not collected: unavailable, not zero. An already-entered view can follow a join, and one visit can view multiple challenges.

Run `challenge-discovery.sql` in published project analytics, changing the two UTC boundaries to two consecutive Monday midnights in SAST separated by 14 days. Wait until both weeks have ended. For the month snapshot above use `toStartOfMonth` instead of `toMonday`, from `2026-11-30 22:00:00` inclusive to `2026-12-27 15:35:16` exclusive UTC. The pre-release equal-week results were:

| SAST | Viewing visits | List | Detail | Entered view | Started | Confirmed | Failed | Open, unjoined → start |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| 7–13 Dec | 13 | 0 | 13 | 3 | 4 | 4 | 0 | 4 of 8 |
| 14–20 Dec | 97 | 1 | 97 | 87 | 10 | 10 | 0 | 10 of 12 |

Use **viewing_visits** for every primary share (starts 30.8% vs 10.3%). Compare open_starts / open_unjoined only as a separate eligibility lens (50% vs 83.3%). No views means no rate. Rows are anonymous visits, not people or member counts. Filters require participant role and exclude explicitly flagged test events. Unmarked tests may remain. No account matching or native coverage claim. Do not add Pulse counts.

## What counts

- `global_challenge_viewed`: one verified list or detail view per page instance. Home preloads, background refreshes, errors and retries do not make new views. A real navigation or full reload can recreate the page; the query deduplicates within each visit and week.
- `source` is the history label home or list, otherwise direct_join, direct_standings or direct (unknown origin, including new tabs). `destination` distinguishes join, standings or detail. Only fixed categories, never URL fragments, member IDs or names. An external link is not proof of a push click.
- `#join` only focuses the entry panel. `global_challenge_entry_started` is a valid submission. Success requires a matching returned challenge, account and team choice. Failures have categorical reasons. Retries can produce both failure and success in one visit; no duplicate visits within a column. Updates and withdrawals are separate. Sources may overlap; don't add them.
- `global_challenge_standings_opened`: a loaded board reached by an anchor, an explicit shortcut, or the first category switch on a board not yet recorded. Passive scrolling, missing final snapshots, repeated category changes and query refreshes are not counted. Reopening intentionally can emit another event. Standings after joining requires the full ordered sequence.
- Ordered steps use 1,800 seconds from a qualifying view within the same week. List and detail can overlap. This is a visit-level signal, not necessarily the same challenge. Check two complete post-release weeks before interpreting changes; do not mix partial deployment weeks or compare standings to untracked dates.
