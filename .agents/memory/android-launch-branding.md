---
name: Android launch branding
description: Confirmed logo choice and background for the Android splash screen.
---
Use the FX flame logo and match its green for Android's launch splash.

**Why:** The user explicitly chose the FX flame over the runner logo on 2026-10-10. The repository contains conflicting historical branding.

**How to apply:** Preserve this choice in future Android launch-screen changes. Do not infer that the runner or UFC shield assets are the desired splash branding. This choice does not authorize changes to iOS or website branding.

Native launch changes must be reproducible on the user's Mac, not only in the workspace's generated Android directory.

**Why:** The native directory is excluded from version control; editing it here alone does not deliver the change to the user's build.

**How to apply:** Keep a tracked, repeatable setup script for native resource edits and include its command in Mac build instructions.
