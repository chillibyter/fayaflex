import { useId, type HTMLAttributes } from "react";
import { z } from "zod";
import { PulseEventFlameIcon, PulseEventTrophyIcon, PulseEventJoinIcon } from "@/components/ui/pulse-event-icons";
import "@/styles/pulse-team-event.css";

export type TeamEventCardVariant = "default" | "flame" | "rank" | "join";
export type TeamEventParticipant = { name: string } & (
  | { userId: string; teamId?: never }
  | { teamId: string; userId?: never }
);
export interface TeamEventCardProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  variant?: TeamEventCardVariant;
  participant: TeamEventParticipant;
  eventText: string;
  meta: string;
  occurredAtISO: string;
  relativeTime: string;
  headingLevel?: "h2" | "h3" | "h4";
}

const timestampSchema = z.string().datetime({ offset: true });

/** Presentation only: no auto-posting, networking or inferred event data. */
export default function TeamEventCard({
  variant = "default",
  participant,
  eventText,
  meta,
  occurredAtISO,
  relativeTime,
  headingLevel: Heading = "h3",
  className,
  ...props
}: TeamEventCardProps) {
  const titleId = `pulse-team-event-${useId().replace(/:/g, "")}`;
  const validTimestamp = timestampSchema.safeParse(occurredAtISO).success
    && Number.isFinite(Date.parse(occurredAtISO));
  const participantHref = participant.teamId !== undefined
    ? `/teams/${encodeURIComponent(participant.teamId)}`
    : `/users/${encodeURIComponent(participant.userId)}/profile`;
  return (
    <article
      {...props}
      aria-labelledby={titleId}
      className={["pulse-team-event", `pulse-team-event--${variant}`, className].filter(Boolean).join(" ")}
      data-pulse-event-variant={variant}
    >
      <div className="pulse-team-event__icon" aria-hidden="true">
        {variant === "rank"
          ? <PulseEventTrophyIcon className="pulse-team-event__trophy" />
          : variant === "join"
            ? <PulseEventJoinIcon className="pulse-team-event__join" />
            : <PulseEventFlameIcon className="pulse-team-event__flame" />}
      </div>
      <div className="pulse-team-event__body">
        <Heading id={titleId} className="pulse-team-event__title">
          <strong>
            <a href={participantHref} className="pulse-team-event__participant">
              {participant.name.trim() || (participant.teamId !== undefined ? "Unnamed team" : "Unnamed participant")}
            </a>
          </strong>{" "}{eventText}
        </Heading>
        <p className="pulse-team-event__meta">{meta}</p>
      </div>
      {validTimestamp ? (
        <time className="pulse-team-event__time" dateTime={occurredAtISO}>
          {relativeTime.trim() || occurredAtISO}
        </time>
      ) : (
        <span className="pulse-team-event__time" data-pulse-event-time="unavailable">Time unavailable</span>
      )}
    </article>
  );
}
