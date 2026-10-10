---
name: Native Google sign-in configuration
description: Guard Google client IDs before crossing the native bridge and do not guess OAuth client types.
---
Reject missing or blank Google Web OAuth client IDs before calling the Android plugin; also retain a native rejection safeguard.

**Why:** An explicitly empty client ID overrides native config fallbacks and causes requestIdToken to throw on the Capacitor plugin thread. JavaScript catch blocks cannot contain that process crash.

**How to apply:** Do not swallow Android initialization errors or proceed to sign-in afterward. Do not reuse an iOS OAuth client ID as a guessed Web client ID. The published website supplies the native app's JavaScript, so a frontend configuration correction requires a new published build as well as any separately needed native update.
