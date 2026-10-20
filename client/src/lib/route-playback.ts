const TRAVEL_MS = 8000;
const END_PAUSE_MS = 1100;

/** Frame-driven clock. Pausing clears only the timestamp, not route progress. */
export function createRoutePlayback(onComplete?: () => void) {
  let elapsed = 0;
  let lastTime: number | null = null;
  let completed = false;
  const complete = () => {
    if (completed) return;
    completed = true;
    onComplete?.();
  };
  return {
    complete,
    pause: () => { lastTime = null; },
    frame: (now: number) => {
      if (lastTime !== null) elapsed += Math.max(0, now - lastTime);
      lastTime = now;
      const progress = Math.min(elapsed / TRAVEL_MS, 1);
      if (elapsed >= TRAVEL_MS) complete();
      elapsed %= TRAVEL_MS + END_PAUSE_MS;
      return progress;
    },
  };
}
