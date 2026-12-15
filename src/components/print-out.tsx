/* Printing, which is also how a PDF is made: the browser prints the paper it is given and nothing else of the page. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Puts its children on the paper and opens the browser's print dialog ("Save as PDF" is one of its printers).
 * The styles in index.css hide everything else while printing. `onDone` is called when the dialog closes.
 */
export function PrintOut({ children, onDone }: { children: ReactNode; onDone: () => void }) {
  const [host] = useState(() => { const el = document.createElement("div"); el.id = "print-root"; return el; });
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; }, [onDone]);
  useEffect(() => {
    const finished = () => done.current();
    document.body.append(host);
    document.documentElement.classList.add("printing");
    window.addEventListener("afterprint", finished);
    // a moment, so the paper is laid out before the dialog takes its picture of it
    const id = window.setTimeout(() => window.print(), 120);
    return () => { window.clearTimeout(id); window.removeEventListener("afterprint", finished); document.documentElement.classList.remove("printing"); host.remove(); };
  }, [host]);
  return createPortal(children, host);
}

/** `[paper, print]`: render `paper` anywhere, call `print(<Something />)` to send it to the printer. */
export function usePrinter(): [ReactNode, (paper: ReactNode) => void] {
  const [paper, setPaper] = useState<ReactNode>(null);
  return [paper ? <PrintOut onDone={() => setPaper(null)}>{paper}</PrintOut> : null, setPaper];
}
