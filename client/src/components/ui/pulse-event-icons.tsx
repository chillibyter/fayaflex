import { useId } from "react";

type IconProps = { className?: string };

/** Exact supplied IconFlame.svg paths, gradient, inner fill and highlight. */
export function PulseEventFlameIcon({ className }: IconProps) {
  const gradientId = `pulse-event-flame-${useId().replace(/:/g, "")}`;
  const fill = `url(#${gradientId})`;
  return (
    <svg className={className} viewBox="0 0 48 60" aria-hidden="true" focusable="false" data-pulse-event-icon="flame">
      <defs>
        <linearGradient id={gradientId} x1="24" y1="58" x2="24" y2="4" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--pulse-event-flame-base)" />
          <stop offset="28%" stopColor="var(--pulse-event-flame-green)" />
          <stop offset="50%" stopColor="var(--pulse-event-flame-orange)" />
          <stop offset="78%" stopColor="var(--pulse-event-flame-amber)" />
          <stop offset="100%" stopColor="var(--pulse-event-flame-tip)" />
        </linearGradient>
      </defs>
      <path d="M24 57 C 10 57 4 49 4 38 C 4 33 7 29 10 27 C 11 31 14 31 15 27 C 14 21 17 15 22 4 C 23 13 27 17 31 21 C 33 18 36 20 37 24 C 39 26 44 30 44 38 C 44 49 38 57 24 57 Z" fill={fill} />
      <path d="M24 50 C 16 50 12 44 12 37 C 12 33 14 31 16 29 C 17 32 20 33 21 30 C 20 25 23 21 24 15 C 25 21 28 25 30 28 C 32 26 33 28 33 31 C 35 32 37 35 36 39 C 36 46 32 50 24 50 Z" fill={fill} opacity="var(--pulse-event-flame-inner-opacity)" />
      <ellipse cx="18" cy="42" rx="3" ry="6" fill="var(--pulse-event-highlight)" opacity="var(--pulse-event-flame-highlight-opacity)" />
    </svg>
  );
}

/** Exact supplied IconTrophy.svg, including rim, star, shine and plinth. */
export function PulseEventTrophyIcon({ className }: IconProps) {
  const gradientId = `pulse-event-trophy-${useId().replace(/:/g, "")}`;
  const fill = `url(#${gradientId})`;
  return (
    <svg className={className} viewBox="0 0 48 60" aria-hidden="true" focusable="false" data-pulse-event-icon="trophy">
      <defs>
        <linearGradient id={gradientId} x1="24" y1="4" x2="24" y2="54" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--pulse-event-highlight)" />
          <stop offset="40%" stopColor="var(--pulse-event-gold-light)" />
          <stop offset="80%" stopColor="var(--pulse-event-gold-mid)" />
          <stop offset="100%" stopColor="var(--pulse-event-gold-deep)" />
        </linearGradient>
      </defs>
      <path d="M11 11 Q 6 13 6 19 Q 6 26 13 26" fill="none" stroke={fill} strokeWidth="var(--pulse-event-trophy-handle-stroke)" strokeLinecap="round" />
      <path d="M37 11 Q 42 13 42 19 Q 42 26 35 26" fill="none" stroke={fill} strokeWidth="var(--pulse-event-trophy-handle-stroke)" strokeLinecap="round" />
      <path d="M12 6 L36 6 L35 27 C 35 33 30 37 24 37 C 18 37 13 33 13 27 Z" fill={fill} />
      <ellipse cx="24" cy="6" rx="12" ry="1.5" fill="var(--pulse-event-gold-light)" opacity="var(--pulse-event-trophy-rim-opacity)" />
      <path d="M16 10 Q 15 22 17 28" fill="none" stroke="var(--pulse-event-highlight)" strokeWidth="var(--pulse-event-trophy-shine-stroke)" opacity="var(--pulse-event-trophy-shine-opacity)" strokeLinecap="round" />
      <path d="M24 16 L25.5 20 L29.5 20 L26.5 22.5 L28 26.5 L24 24 L20 26.5 L21.5 22.5 L18.5 20 L22.5 20 Z" fill="var(--pulse-event-highlight)" opacity="var(--pulse-event-trophy-star-opacity)" />
      <rect x="21" y="37" width="6" height="7" fill={fill} />
      <rect x="14" y="44" width="20" height="4" rx="1" fill={fill} />
      <rect x="11" y="48" width="26" height="6" rx="1.5" fill={fill} />
      <rect x="11" y="48" width="26" height="1.5" fill="var(--pulse-event-highlight)" opacity="var(--pulse-event-trophy-base-opacity)" />
    </svg>
  );
}

/** Filled user-plus geometry copied from the supplied TeamEventCard preview. */
export function PulseEventJoinIcon({ className }: IconProps) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true" focusable="false" data-pulse-event-icon="join">
      <circle cx="9" cy="8" r="4" fill="var(--pulse-event-join-person)" />
      <path d="M2 21 C 2 16.5 5 14 9 14 C 13 14 16 16.5 16 21 Z" fill="var(--pulse-event-join-person)" />
      <circle cx="19" cy="11" r="4" fill="var(--pulse-event-join-plus-fill)" />
      <path d="M19 9 L 19 13 M 17 11 L 21 11" stroke="var(--pulse-event-join-plus-ink)" strokeWidth="var(--pulse-event-join-plus-stroke)" strokeLinecap="round" />
    </svg>
  );
}
