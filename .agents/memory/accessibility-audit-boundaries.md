---
name: Accessibility audit boundaries
description: Avoid confusing preview tooling and automated scan completion with product accessibility.
---

On the proxied development preview, the Replit development banner can intercept clicks on top-positioned toast controls.

**Why:** A sync-toast audit timed out on dismissal because the banner intercepted pointer events, not because the app button was disabled.

**How to apply:** Keep app overlays and authentication intact. In isolated browser fixtures only, prevent the development banner from intercepting pointers; classify its findings separately from product findings.

Treat axe incomplete results as manual-review items, especially for gradient backgrounds. Passing scenario execution does not mean accessibility passed.

**Why:** Axe could not determine contrast for the supplied flame hero. Manual WCAG calculations showed white text failed even against the darkest gradient stops.

**How to apply:** Report limitations and actual violations. Ask before overriding the user's exact ZIP-colour decisions; do not silently disable failing rules or call an audit clean because its runner completed.

Wait for theme transitions to finish before auditing final-state contrast. Also test nested light/dark preview sections: an ancestor dark selector can incorrectly override a nearer light theme.

**Why:** Immediate theme-switch scans measured intermediate foreground/background colours, while mixed-theme previews exposed real selector leakage. These are different issues, not reasons to disable contrast checks.

**How to apply:** Settle transitions in fixtures and prefer inherited theme tokens for coloured ink. Preserve incomplete results for manual review.
