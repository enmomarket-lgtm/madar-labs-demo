/* Screen sizes the layout depends on. Sizes that only change spacing are done in CSS; these change what is on the page.
   The queries are written as Tailwind writes its own, so the two never disagree, also when the browser is zoomed. */
import { useCallback, useSyncExternalStore } from "react";

function useMedia(query: string) {
  const subscribe = useCallback((changed: () => void) => {
    const list = window.matchMedia(query);
    list.addEventListener("change", changed);
    return () => list.removeEventListener("change", changed);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
}

/** A phone: tabs at the bottom instead of the rail, cards instead of wide tables. Matches Tailwind's `max-md`. */
export const useIsPhone = () => useMedia("(width < 48rem)");
/** No room for a list beside the open item: one of the two at a time. Matches Tailwind's `max-lg`. */
export const useIsNarrow = () => useMedia("(width < 64rem)");
/** The rail shows icons only, and the demo person moves to the top bar. Matches Tailwind's `max-xl`. */
export const useIsCompact = () => useMedia("(width < 80rem)");
