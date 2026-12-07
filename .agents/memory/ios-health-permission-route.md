---
name: iOS Health permission route
description: How iPhone members re-grant FayaFlex Health access and why the app cannot deep-link to it.
---
iOS offers no public link to an app's Health permission page (Settings > Health > Data Access & Devices > FayaFlex, or Health app > profile > Apps). Apple's own permission sheet (the "Allow FayaFlex to access your Health data?" screen) is the reliable route. The user confirmed in Dec 2026 that disconnecting and reconnecting brings that screen up.

**Why:** Opening Settings landed members on the Notifications area of FayaFlex's settings page. Opening the Health app didn't help either, because FayaFlex is not listed there if the sheet never appeared on that phone.

**How to apply:** Fix-access buttons should call the same permission request that Connect uses before falling back to opening the Health app. Never use private App-prefs links, because Apple can reject apps that use them.
