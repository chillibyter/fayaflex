import { forwardRef, useState, type HTMLAttributes } from "react";
import "../../styles/pulse-avatar.css";

export type PulseAvatarSize = "sm" | "md" | "lg" | "xl";
export type PulseAvatarVariant = "default" | "brand" | "flame" | "outline";

export interface PulseAvatarIdentity {
  name?: string | null;
  kind?: "member" | "team";
  src?: string | null;
  variant?: PulseAvatarVariant;
}

export interface PulseAvatarProps
  extends Omit<HTMLAttributes<HTMLSpanElement>, "children">, PulseAvatarIdentity {
  size?: PulseAvatarSize;
}

function initialsFor(name: string | null | undefined, kind: "member" | "team") {
  const clean = name?.trim() ?? "";
  if (!clean) return "??";
  if (kind === "team") {
    return Array.from(clean.replace(/[^\p{L}]/gu, "")).slice(0, 2).join("").toUpperCase() || "??";
  }
  const words = clean.split(/\s+/u);
  const first = Array.from(words[0])[0] ?? "";
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] ?? "" : "";
  return (first + last).toUpperCase() || "??";
}

/* Keyed by source so a changed URL always gets a fresh error state, including
   switching back to a URL that previously failed. No stale error effects. */
function Photo({ src, initials }: { src: string; initials: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? <>{initials}</> : (
    <img src={src} alt="" aria-hidden="true" onError={() => setFailed(true)} />
  );
}

export const PulseAvatar = forwardRef<HTMLSpanElement, PulseAvatarProps>(
  (
    { name, kind = "member", src, variant = "default", size = "md", className, ...props },
    ref,
  ) => {
    const initials = initialsFor(name, kind);
    const label = name?.trim() || (kind === "team" ? "Unnamed team" : "Unnamed member");
    return (
      <span
        role="img"
        aria-label={label}
        {...props}
        ref={ref}
        className={["pulse-avatar", `pulse-avatar--${size}`, `pulse-avatar--${variant}`, className].filter(Boolean).join(" ")}
      >
        {src?.trim() ? <Photo key={src} src={src} initials={initials} /> : initials}
      </span>
    );
  },
);
PulseAvatar.displayName = "PulseAvatar";

export interface PulseAvatarStackProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  items: readonly (PulseAvatarIdentity & { id?: string })[];
  size?: PulseAvatarSize;
}

/** At most three identities plus the source-style outline overflow avatar. */
export const PulseAvatarStack = forwardRef<HTMLSpanElement, PulseAvatarStackProps>(
  ({ items, size = "lg", className, ...props }, ref) => {
    const remaining = Math.max(0, items.length - 3);
    return (
      <span
        role="group"
        aria-label={items.length ? `${items.length} members` : "No members"}
        {...props}
        ref={ref}
        className={["pulse-avatar-stack", className].filter(Boolean).join(" ")}
      >
        {items.slice(0, 3).map((item, index) => (
          <PulseAvatar key={item.id ?? index} {...item} size={size} />
        ))}
        {remaining > 0 && (
          <span
            role="img"
            className={`pulse-avatar pulse-avatar--${size} pulse-avatar--outline pulse-avatar--overflow`}
            aria-label={`${remaining} additional members`}
          >
            +{remaining}
          </span>
        )}
      </span>
    );
  },
);
PulseAvatarStack.displayName = "PulseAvatarStack";
