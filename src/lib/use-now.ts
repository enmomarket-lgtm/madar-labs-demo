import { useEffect, useState } from "react";

/** The current time, refreshed every `everyMs`. For countdowns and "day 3 of 15". */
export function useNow(everyMs: number, active = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setNow(Date.now()), everyMs);
    return () => window.clearInterval(id);
  }, [everyMs, active]);
  return now;
}
