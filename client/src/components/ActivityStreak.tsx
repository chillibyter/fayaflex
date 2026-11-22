import { useId, useState } from "react";
import { Flame, Info, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface ActivityStreakProps {
  count: number | null | undefined;
  loading?: boolean;
  error?: boolean;
  teammate?: boolean;
}

/** A read-only explanation of the server-calculated SAST activity streak. */
export default function ActivityStreak({ count, loading = false, error = false, teammate = false }: ActivityStreakProps) {
  const [open, setOpen] = useState(false);
  const headingId = useId();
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
          aria-label={`${teammate ? "Teammate: " : ""}${label}. About activity streaks`}
          data-testid="activity-streak"
        >
          <Flame className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span role="status" aria-live="polite" aria-busy={loading && !error}>
            {loading && !error ? (
              <><span className="sr-only">{label}</span><span aria-hidden="true" className="inline-block h-4 w-24 rounded motion-safe:animate-pulse" style={{ background: "var(--surface-sunken)" }} /></>
            ) : label}
          </span>
          <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 id={headingId} className="font-bold" style={{ fontFamily: "var(--font-display)" }}>How activity streaks work</h3>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close streak explanation" className="-mr-2 -mt-2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-3">
          <p>Each South African calendar day (SAST, UTC+2) counts once with at least one recorded workout or positive calories, steps, duration or distance—even with duplicate records.</p>
          <p>Yesterday’s streak stays active until today ends; missing a day resets it. Empty sync rows and opening the app don’t count; future dates are ignored.</p>
          <p>Late or backfilled syncs recalculate the full history. Earned badges stay yours.</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
