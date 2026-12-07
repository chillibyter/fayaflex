---
name: Health record date assignment
description: How health timestamps must be turned into calendar days on Android/iOS sync, and a partial-permission blind spot.
---

Only exact UTC-midnight bucket timestamps get special handling; real timestamps (workouts, calorie samples) use the phone's local date.

**Why:** A blanket +12h shift (meant for UTC-midnight buckets) moved every record after 14:00 SAST into the next day. Evening workout calories landed on tomorrow, and on the same day were dropped by the server as "future-dated".

**How to apply:** Any new date mapping for health data must go through the shared local-date helper and keep its timezone tests passing (run with TZ=Africa/Johannesburg).

Android permission check passes if ANY Health Connect permission is granted, so a member with steps allowed but exercise off syncs steps with zero workouts and no prompt. Production sync logs show `detailedWorkouts=` per sync; correlate by time with the member's last_sync_at.
