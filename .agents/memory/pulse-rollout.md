---
name: Pulse rollout approval rules
description: User-imposed scope and approval boundaries for the Pulse Edition 04 rollout.
---

Implement the supplied Pulse design-system brief one numbered task at a time. Never bundle tasks into one commit or PR. Stop after each task and ask “Task N complete. Ready for Task N+1?” Wait for explicit approval.

**Why:** The user explicitly requires small, reviewable changes rather than an autonomous full redesign.

The user approved the supplied Edition 04 ZIP as authoritative when it differs from the original brief's counts: retain all 27 colour tokens and 17 type styles. Remove conflicting legacy font/shadow definitions and avoid duplicate Google Fonts CSS imports.

**Why:** The export contains CSS rather than tokens.json, and its actual definitions take precedence over the brief's summary counts.

For Button conflicts, the user approved primary/secondary/flame/ghost, contrast-safe dark text on coloured fills in both themes, and a minimum 44px touch target. Keep legacy buttons unchanged while introducing the Pulse component.

**Why:** The ZIP's Button README and CSS disagree about danger versus flame, text colour, and small-button height; the user chose the accessible interpretation rather than exact CSS reproduction.

For Chips, the user instead explicitly chose exact ZIP CSS: six brief variants, white text on coloured fills, nowrap and 18px line-height. Preserve the supplied reduced-motion rule.

**Why:** This was a separate choice from the accessible Button decision; do not generalize the Button exception to other components or claim the Chips are contrast-remediated.

The user subsequently approved accessibility repairs in three separately reviewed parts: control names, page structure, then contrast. Contrast repairs may override previously approved exact ZIP colours where necessary while retaining FayaFlex branding.

**Why:** The accessibility audit found unnamed controls, structural issues and failed text contrast, including the flame hero. The original two-part repair proposal exceeded the ten-file limit.

**How to apply:** Keep each repair part within ten files and wait for approval between parts. The contrast approval supersedes exact-colour requirements only where needed for accessibility; it does not authorize unrelated redesign.

For Avatars, the user chose CSS/preview appearance (four circular sizes and four variants) plus README behavior (member/team initials, unnamed fallback, three visible identities plus overflow).

**Why:** The README disagrees with the CSS about sizes and team shape; this explicitly resolves those differences without redesigning existing avatars.

The user subsequently approved dark ink on brand/flame avatars in dark mode, overriding exact source CSS for those two text colours only.

**Why:** The source dark selector made brand initials invisible and flame initials difficult to read. Keep light-mode colours and other avatar appearance unchanged.

For StatBadge, the user approved the accessible interpretation: mono values by default, optional display face, contrast-safe coloured fills, and explicit increase/decrease labels in both themes.

**Why:** Source CSS and README disagree about typography, and the source dark selector incorrectly turns downward deltas green.

For IntensityBar, the user explicitly chose the supplied CSS behavior: gradient stretches over the filled width and width transitions take 400ms, not a fixed full-track scale or 320ms.

**Why:** Both alternatives were explained; retain that choice while respecting reduced-motion preferences and clamping finite inputs.

Setup-strip completion uses the existing server-backed health, team and meaningful-activity status, not clicks or new local milestone flags. Only its dismissal preference is device-local and account-scoped.

**Why:** The three-step setup checklist is not a redefinition of the existing meaningful-activity activation metric. Keeping those separate avoids silently changing historical analytics or competing with durable milestone work.

LogSheet has only Sync and Log manually. The user explicitly removed “Start a workout” after being told no in-app recorder exists.

**Why:** Do not imply that FayaFlex starts recording, or add watch-recording guidance or a new recorder without a separate request.

**How to apply:** Touch at most ten files per task; ask before splitting larger work or adding any package. Report at most five bullets, name changed files, and verify the running surface in light and dark mode. Preserve user data; obtain written migration approval before destructive changes. Use the supplied Edition 04 design assets and tokens, not invented replacements. The linked Claude artifact required sign-in; use the user's uploaded design-system ZIP instead.

Team-event rollout establishes a silent baseline, then announces observed changes rather than reconstructing historical rank movement. Collection must not send pushes or expose team events outside current membership.

**Why:** Existing standings describe current rank, not when a team moved. Launching the new feed should not flood members with old joins and records or claim that one participant caused a team-wide ranking change.

**How to apply:** Treat rank changes as observed standings changes, preserve existing scoring rules, and distinguish the event collector from notification delivery and member-authored posts.

Keep automatic workout posting enabled. The workout-first composer is for recorded, unshared sessions, not health data still awaiting device sync.

**Why:** The user explicitly chose to preserve automatic posts rather than require confirmation for every workout. Guessing that historical manual rows are unshared from their captions could duplicate existing posts.

**How to apply:** Only suggest workouts with a reliable sharing identity, preserve drafts, serialize automatic and confirmed posting, and never resurrect an intentionally deleted or excluded post as a suggestion.
