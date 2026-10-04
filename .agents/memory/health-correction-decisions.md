---
name: Health calorie correction semantics
description: Audited FayaFlex-only deductions must survive high-water-mark health syncing.
---
Treat an explicitly approved calorie correction as a FayaFlex-only source/day deduction, not deletion of the underlying Apple Health workout.

**Why:** Health syncing deliberately preserves maximum daily totals. Simply lowering an activity or deleting a feed post allows the next sync to undo the correction. Preserving the source workout also avoids ambiguity about whether its calories disappeared from later provider totals.

**How to apply:** Keep an audited exclusion, apply it to incoming source/day totals before high-water-mark comparison, and block re-posting by external workout identity. Serialize corrections and sync for that source/day. Explain that source Health data, steps, and distance remain unchanged. Do not also delete the source workout as part of this operation or assume a source deletion automatically reverses/reconciles a FayaFlex deduction.