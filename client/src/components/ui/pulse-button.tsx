import { forwardRef, type ButtonHTMLAttributes } from "react";
import "../../styles/pulse-button.css";

export interface PulseButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "flame" | "ghost";
  size?: "sm" | "md" | "lg";
  block?: boolean;
}

/**
 * Native Pulse Edition 04 button. Defaults to type="button" to avoid accidental
 * form submission; pass type="submit" for form actions. Icon-only callers must
 * supply an accessible name (aria-label or aria-labelledby).
 */
export const PulseButton = forwardRef<HTMLButtonElement, PulseButtonProps>(
  (
    {
      variant = "primary",
      size = "md",
      block = false,
      type = "button",
      className,
      ...props
    },
    ref,
  ) => (
    <button
      {...props}
      ref={ref}
      type={type}
      className={[
        "pulse-button",
        `pulse-button--${variant}`,
        `pulse-button--${size}`,
        block && "pulse-button--block",
        className,
      ].filter(Boolean).join(" ")}
    />
  ),
);

PulseButton.displayName = "PulseButton";
