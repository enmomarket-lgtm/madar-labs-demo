import { useEffect, useState } from "react";

/** The value as it was a moment ago: what is being typed is asked of the server once the person pauses, not at every letter. */
export function useDebounced<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    if (!ms) return;
    const id = window.setTimeout(() => setLate(value), ms);
    return () => window.clearTimeout(id);
  }, [value, ms]);
  return ms ? late : value;
}
