import { useEffect, useState } from "react";

/** Re-evaluate selection and countdown even when the API phase is cached.
 * Refresh immediately after background suspension; remove every listener/timer. */
export function useChallengeHeroClock() {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    update();
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return now;
}
