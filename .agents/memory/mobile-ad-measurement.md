---
name: Mobile ad measurement
description: Keep Meta measurement opt-in and confirm real events before advertising.
---
Use consent-based native measurement, not a website pixel or general analytics forwarding. Never use workouts or health signals for ad measurement.

**Why:** Meta's iOS and Android SDKs can prioritise the remote automatic-event setting over a local false value. The dashboard showed automatic logging enabled when integration began. AEM eligibility cannot be inferred from SDK setup.

**How to apply:** Require automatic logging and matching off remotely before release and check consent, withdrawal and actual payloads on devices. Native builds happen separately; ignored Android sources need the existing customised project, not a fresh generated project. Do not assume web hosting secrets are present on the native build machine.
