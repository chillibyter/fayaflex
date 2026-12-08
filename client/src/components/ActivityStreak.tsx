import { useId, useMemo, useState } from "react";
import { CalendarDays, Flame, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";

export interface ActivityStreakProps {
  count: number | null | undefined;
  loading?: boolean;
  error?: boolean;
  teammate?: boolean;
  /** SAST days (YYYY-MM-DD) that count toward the streak, from the server. */
  activeDates?: readonly string[];
}

const SAST_TODAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Johannesburg", year: "numeric", month: "2-digit", day: "2-digit",
});
/** Local-midnight Date for a YYYY-MM-DD string, so the calendar shows that exact day. */
function toLocalDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Streak pill; tapping it shows a read-only calendar of the days with activity. */
export default function ActivityStreak({ count, loading = false, error = false, teammate = false, activeDates }: ActivityStreakProps) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
  const today = useMemo(() => toLocalDate(SAST_TODAY.format(new Date())), []);
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const days = useMemo(() => (activeDates ?? []).map(toLocalDate), [activeDates]);
  const earliest = days[0] ?? today;
  const monthCount = days.filter(d => d.getFullYear() === month.getFullYear() && d.getMonth() === month.getMonth()).length;
  const valid = typeof count === "number" && Number.isSafeInteger(count) && count >= 0;
  const label = error ? "Streak unavailable" : loading ? "Loading streak" :
    valid ? `${count} day streak` : "Streak unavailable";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="mt-3 inline-flex min-h-[44px] min-w-[44px] max-w-full items-center justify-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--ink-on-inverse)]"
          style={{ background: "var(--surface)", color: "var(--ink)", borderColor: "var(--line)", fontFamily: "var(--font-sans)" }}
          aria-label={`${teammate ? "Teammate: " : ""}${label}. Show workout days`}
          data-testid="activity-streak"
        >
          <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span role="status" aria-live="polite" aria-busy={loading && !error}>
            {loading && !error ? (
              <><span className="sr-only">{label}</span><span aria-hidden="true" className="inline-block h-4 w-24 rounded motion-safe:animate-pulse" style={{ background: "var(--surface-sunken)" }} /></>
            ) : label}
          </span>
          <CalendarDays className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        aria-labelledby={headingId}
        className="w-[min(22rem,calc(100vw-2rem))] rounded-xl p-4 text-sm leading-relaxed"
        style={{ background: "var(--surface-raised)", color: "var(--ink)", borderColor: "var(--line)", fontFamily: "var(--font-sans)", boxShadow: "var(--shadow-md)" }}
        sideOffset={8}
        collisionPadding={16}
        data-testid="activity-streak-explanation"
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 id={headingId} className="font-bold" style={{ fontFamily: "var(--font-display)" }}>Workout days</h3>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close workout calendar" className="-mr-2 -mt-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {activeDates === undefined ? (
          <p className="text-muted-foreground">Workout days are unavailable right now.</p>
        ) : (
          <>
            <Calendar
              month={month}
              onMonthChange={setMonth}
              fromMonth={new Date(earliest.getFullYear(), earliest.getMonth(), 1)}
              toMonth={new Date(today.getFullYear(), today.getMonth(), 1)}
              showOutsideDays={false}
              modifiers={{ active: days }}
              modifiersClassNames={{ active: "streak-day-active" }}
              className="mx-auto w-fit p-0"
              classNames={{ day_today: "font-bold underline underline-offset-4" }}
            />
            <p className="mt-3 flex items-center gap-2 text-xs" data-testid="activity-streak-month-count">
              <span aria-hidden="true" className="inline-block h-3 w-3 rounded-full" style={{ background: "hsl(var(--primary))" }} />
              {monthCount === 1 ? "1 active day" : `${monthCount} active days`} this month
            </p>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
