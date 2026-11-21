import { forwardRef, type HTMLAttributes } from "react";
import "../../styles/pulse-rank.css";

export type PulseRankSize = "sm" | "md" | "lg";

export interface PulseRankProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  /** Positive safe integer only. Invalid ranks render nothing, never a placement. */
  rank: number;
  size?: PulseRankSize;
}

/** Source-style rank circle. Ranks 1–3 use brand; rank 4 onward is neutral.
 * NaN, infinities, fractions, zero, negatives and unsafe integers return null.
 */
export const PulseRank = forwardRef<HTMLSpanElement, PulseRankProps>(
  ({ rank, size = "md", className, ...props }, ref) => {
    if (!Number.isSafeInteger(rank) || rank < 1) return null;

    return (
      <span
        {...props}
        ref={ref}
        role="img"
        aria-label={`Rank ${rank}`}
        className={[
          "pulse-rank ff-rank",
          `pulse-rank--${size}`,
          rank >= 4 && "pulse-rank--neutral",
          className,
        ].filter(Boolean).join(" ")}
      >
        {rank}
      </span>
    );
  },
);

PulseRank.displayName = "PulseRank";
