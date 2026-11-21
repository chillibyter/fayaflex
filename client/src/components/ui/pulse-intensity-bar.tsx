import { forwardRef, type CSSProperties, type HTMLAttributes } from "react";
import "../../styles/pulse-intensity-bar.css";

export interface PulseIntensityBarProps extends Omit<HTMLAttributes<HTMLDivElement>, "children"> {
  value: number;
  /** Optional visible header. Without a nonblank label, accessible name is Intensity. */
  label?: string;
}

/** Finite values clamp to [0, 100]. Nonfinite values are explicitly unavailable,
 * not zero: no fill or aria-valuenow is rendered; aria-valuetext is Unavailable.
 * Source behavior: gradient stretches with fill; width transitions for 400ms.
 * No live-region announcements by default.
 */
export const PulseIntensityBar = forwardRef<HTMLDivElement, PulseIntensityBarProps>(
  ({ value, label, className, style, ...props }, ref) => {
    const available = Number.isFinite(value);
    const clamped = available ? Math.min(100, Math.max(0, value)) : undefined;
    const visibleLabel = label?.trim();
    const displayValue = clamped === undefined ? "Unavailable" : `${clamped}%`;
    const progressStyle = {
      ...style,
      ...(clamped === undefined ? {} : { "--pulse-intensity-progress": `${clamped}%` }),
    } as CSSProperties;

    return (
      <div
        {...props}
        ref={ref}
        role="progressbar"
        aria-label={visibleLabel || "Intensity"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-valuetext={available ? undefined : "Unavailable"}
        className={["pulse-intensity", className].filter(Boolean).join(" ")}
        style={progressStyle}
      >
        {visibleLabel ? (
          <div className="pulse-intensity__header" aria-hidden="true">
            <span>{visibleLabel}</span>
            <strong>{displayValue}</strong>
          </div>
        ) : !available ? (
          <span className="pulse-intensity__unavailable" aria-hidden="true">Unavailable</span>
        ) : null}
        <div className="pulse-intensity__track" aria-hidden="true">
          {available && <div className="pulse-intensity__fill" />}
        </div>
      </div>
    );
  },
);
PulseIntensityBar.displayName = "PulseIntensityBar";
