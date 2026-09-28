---
name: Post-merge timeout overrides
description: Immediate post-merge retries can retain the previous timeout despite updated saved configuration.
---
Pass an explicit timeout when retrying setup immediately after increasing the saved post-merge timeout.

**Why:** An immediate retry still used the old 20-second limit even though reading the saved configuration confirmed 180 seconds. An explicit override was honored and setup succeeded.

**How to apply:** Save the intended timeout for future merges, then supply the same timeout to the immediate setup retry. Check the timeout reported in the result rather than assuming the updated configuration was used.