---
name: Phone broadcast safety
description: Why owner broadcasts require explicit website confirmation and conservative retry semantics.
---

Owner broadcasts require explicit confirmation on the website; publishing or previewing must never authorize a send. Native-app usage remains the recipient channel, not an alternate admin-origin exception.

**Why:** Cookie authentication can take precedence over a supplied bearer header. Merely checking that a bearer header exists does not make a cross-origin owner action safe.

**How to apply:** Preserve same-origin checks and actual owner authorization independently. Do not restore a localhost/native-origin exception based on header syntax.

An interrupted broadcast may resume only approved, never-attempted recipients. Accepted, rejected and uncertain attempts must not be silently retried.

**Why:** A provider can accept a push before its response or persistence fails. SDK-level retries can also duplicate an ostensibly single application attempt.

**How to apply:** Review transport retry behavior as well as queue state. Use an explicit resume confirmation, a bounded approval window, and truthful user-level outcome labels; acceptance is not proof of phone delivery.

Automatic engagement alerts share SAST quiet hours (22:00–08:00), a three-per-day cap and four-hour spacing; conversational messages remain separate.

**Why:** The owner asked for relevant teammate, rank-gap and challenge-deadline notifications rather than generic bursts. Deadline reminders need priority over routine nudges; missed nudges should not be replayed later.

**How to apply:** Preserve durable per-member claims before external sends, independent preference controls and specific screen links. Use real calorie units for challenge gaps, never invented points. Do not test by sending pushes to production members.
"Join the challenge" invitations go only to members who have not entered yet (owner approved for the December 2026 Summer Challenge). Each new campaign needs its own campaign id and owner-approved copy; never reuse an existing id, because the ledger allows one send per id.

**Why:** People who have already entered should not get a message asking them to join. A reused id would show the campaign as already sent.

**How to apply:** Add a new campaign definition with a block rule tied to the challenge's entry cutoff, and get the owner to approve the wording before release.
