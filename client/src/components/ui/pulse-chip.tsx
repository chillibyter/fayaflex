import { forwardRef, type HTMLAttributes } from "react";
import "../../styles/pulse-chip.css";

export type PulseChipWorkoutCategory = "strength" | "cardio" | "mobility" | "sport";

export type PulseChipProps = HTMLAttributes<HTMLSpanElement> & (
  | {
      variant?: "default" | "brand" | "flame" | "outline" | "live-pulse";
      category?: never;
    }
  | {
      variant: "workout-type";
      category: PulseChipWorkoutCategory;
    }
);

/** Descriptive native span, not an action. Matches supplied Edition 04 CSS. */
export const PulseChip = forwardRef<HTMLSpanElement, PulseChipProps>(
  ({ variant = "default", category, className, ...props }, ref) => (
    <span
      {...props}
      ref={ref}
      className={[
        "pulse-chip",
        `pulse-chip--${variant}`,
        variant === "workout-type" && `pulse-chip--workout-${category}`,
        className,
      ].filter(Boolean).join(" ")}
    />
  ),
);

PulseChip.displayName = "PulseChip";
