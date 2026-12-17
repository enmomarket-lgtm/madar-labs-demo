import { useEffect, useRef, useState } from "react";

/**
 * A text that is saved when its field is left: no save button.
 * - `draft` is what is being typed; null = show what is saved, which may also change elsewhere.
 * - It is sent once, also when the page is left with Back, where the browser sends no blur.
 * - If it cannot be saved, the typed text stays in the field. What is typed while a save is on its way is never cleared by its answer.
 */
export function useAutosave(saved: string, send: (text: string) => Promise<unknown>) {
  const [draft, setDraft] = useState<string | null>(null), sent = useRef<string | null>(null);
  const type = (text: string | null) => { sent.current = null; setDraft(text); };
  const leave = (then?: () => void) => {
    if (draft === null || sent.current === draft) return;
    if (draft.trim() === saved) { setDraft(null); then?.(); return; }
    sent.current = draft;
    send(draft).then(() => { setDraft((now) => (now === draft ? null : now)); then?.(); }, () => { sent.current = null; });
  };
  useSaveOnLeave(leave);
  return { draft, type, leave };
}

/** Runs the latest `save` when the component goes away. */
export function useSaveOnLeave(save: () => void) {
  const latest = useRef(save);
  useEffect(() => { latest.current = save; });
  useEffect(() => () => latest.current(), []);
}
