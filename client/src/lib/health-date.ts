const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Turn a Health Connect / HealthKit timestamp into the member's local calendar date.
 *
 * Health Connect day buckets can come back as UTC midnight ("2026-04-03T00:00:00Z")
 * meaning "the 3rd". For members west of UTC, reading that in local time gives the
 * 2nd, so only those exact-midnight values are read at UTC noon instead.
 *
 * Real moments in time (a workout at 17:30, a calorie sample at 19:00) must be read
 * in local time as they are. Shifting them by 12 hours moved every afternoon and
 * evening record into the next day.
 */
export function healthLocalDate(isoString: string, now: Date = new Date()): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoString)) return isoString;
  const date = new Date(isoString);
  if (isNaN(date.getTime())) {
    console.warn("[HealthService] Failed to parse date:", isoString);
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }
  const isUtcMidnight = date.getUTCHours() === 0 && date.getUTCMinutes() === 0
    && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
  if (isUtcMidnight) {
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
