import { forwardRef, type HTMLAttributes } from "react";
import "../../styles/pulse-stat-badge.css";

export type PulseStatBadgeVariant = "default" | "brand" | "inverse" | "flame";
export type PulseStatBadgeValueStyle = "mono" | "display";
export interface PulseStatBadgeDelta {
  value: string;
  direction: "up" | "down" | "neutral";
}

export interface PulseStatBadgeProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  label: string;
  value: string | number;
  variant?: PulseStatBadgeVariant;
  valueStyle?: PulseStatBadgeValueStyle;
  delta?: PulseStatBadgeDelta;
}

const directions = {
  up: { label: "Increase", arrow: "↑" },
  down: { label: "Decrease", arrow: "↓" },
  neutral: { label: "No change", arrow: "→" },
} as const;

/** Non-live grouped statistic. Values (including zero) are displayed verbatim.
 * Explicit direction text supplements colour; no data fetching or formatting.
 */
export const PulseStatBadge = forwardRef<HTMLDivElement, PulseStatBadgeProps>(
  ({ label, value, variant = "default", valueStyle = "mono", delta, className, ...props }, ref) => {
    const change = delta ? directions[delta.direction] : undefined;
    const accessibleLabel = `${label}: ${value}${delta && change ? `. ${change.label}: ${delta.value}` : ""}`;
    return (
      <div
        role="group"
        aria-label={accessibleLabel}
        {...props}
        ref={ref}
        className={["pulse-stat-badge", `pulse-stat-badge--${variant}`, className].filter(Boolean).join(" ")}
      >
        <span className="pulse-stat-badge__label" aria-hidden="true">{label}</span>
        <span className={`pulse-stat-badge__value pulse-stat-badge__value--${valueStyle}`} aria-hidden="true">
          {value}
        </span>
        {delta && change && (
          <span className={`pulse-stat-badge__delta pulse-stat-badge__delta--${delta.direction}`} aria-hidden="true">
            <span>{change.arrow}</span>
            <span>{change.label}: {delta.value}</span>
          </span>
        )}
      </div>
    );
  },
);
PulseStatBadge.displayName = "PulseStatBadge";
