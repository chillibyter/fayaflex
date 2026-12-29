---
name: Portable npm installs
description: Avoid machine-specific download URLs in the shared npm lockfile.
---
Keep registry package entries portable between development and native builds, retaining the pinned version, alias metadata and integrity when omitting environment-specific resolved URLs.

**Why:** npm on the owner's Mac reported `Exit handler never called!` after DNS failures fetching internal registry URLs from a synced lockfile. Changing the default registry alone does not remove explicit tarball URLs.

**How to apply:** Check lockfile changes after dependency updates and test a clean install with the configured registry and project patches. Never change custom non-registry sources or disable the workspace firewall.
