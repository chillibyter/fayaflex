---
name: Map provider credential boundary
description: Why workout maps use a restricted browser credential rather than a hidden server token.
---
Use a MapTiler maps API key for browser tile requests, never a service/admin token. Treat the maps key as browser-visible even when supplied through workspace Secrets. Restrict its allowed origins and monitor usage in MapTiler Cloud.

**Why:** The owner selected MapTiler to replace watermarked anonymous maps. Direct browser tile delivery avoids routing every feed image through the app server, but it cannot keep the credential confidential. Storing a key in Secrets does not make a frontend credential private.

**How to apply:** Preserve this distinction when rotating credentials or changing providers. Verify permissions for commercial use and exported/shared map imagery separately; successful map loading does not establish those licence rights.

Workout routes should use FayaFlex green consistently, rather than inheriting the workout category's accent, against a dark outdoor map.

**Why:** The owner supplied a dark terrain-map reference and explicitly requested the route in FayaFlex green instead of the reference's orange.

**How to apply:** Preserve this brand treatment for feed and expanded route maps when changing workout-card colours or map providers.

“Entire workout card” means the full feed post surface, including author and social actions, not only an inset workout panel. Metrics must leave the map visibly showing underneath.

**Why:** The owner explicitly rejected the inset-map implementation as not implementing the requested full-card effect.

**How to apply:** Check the feed composition, not just the isolated workout component, when changing map layouts. Keep expanded comments separate and retain ordinary cards when no visible route exists.
