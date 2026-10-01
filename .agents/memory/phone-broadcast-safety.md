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