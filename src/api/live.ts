/**
 * With a server the lab is shared: when someone else changes a record, the server says so and this screen asks again.
 * Only the kind of change travels this way ("receipts", "catalog"), never a record: what a person may see is still asked for, and answered, per person.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { API_BASE } from "./http-api";

/** Whether the server is telling us about changes. While it is not, the screens ask again more often. */
export const live = { connected: false };

/** What to ask again after each kind of change: the first part of the query keys. */
const AFFECTED: Record<string, string[]> = {
  receipts: ["receipts", "receipt", "notices", "archive", "report", "hints", "undo"],
  catalog: ["materials", "suppliers", "lookups", "developments", "projects", "archive", "accounts"],
};
/** Who is signed in is never asked again because of someone else's work. */
const KEPT = "me";

/** The server sends a sign of life every 25 s (backend/src/events.ts). A stream that says nothing for longer than this tells us nothing. */
const QUIET = 40_000;
/** The first sign of life is sent as the stream opens. A proxy that holds the lines back lets the stream open, and then nothing comes. */
const FIRST = 5_000;

/**
 * Listens to the server. `live.connected` is true only while the stream is really delivering: it opened, its first sign of
 * life came at once, and it has not been silent since. Otherwise the screens keep asking again by themselves.
 */
export function watchServer(onTopic: (topic: string) => void): () => void {
  if (typeof EventSource === "undefined") return () => undefined;
  let source: EventSource | null = null, timer = 0, closed = false;
  let openedAt = 0, heard = 0, prompt = false, wasConnected = false;
  const trust = (yes: boolean) => {
    if (yes === live.connected) return;
    live.connected = yes;
    // back after a gap: anything may have happened meanwhile
    if (yes && wasConnected) onTopic("all");
    if (yes) wasConnected = true;
  };
  const open = () => {
    source = new EventSource(API_BASE + "/events");
    source.onopen = () => { openedAt = Date.now(); prompt = false; trust(false); };
    source.addEventListener("beat", () => {
      heard = Date.now();
      if (!prompt && heard - openedAt <= FIRST) prompt = true;
      if (prompt) trust(true);
    });
    source.onmessage = (e) => { heard = Date.now(); onTopic(String(e.data)); };
    source.onerror = () => {
      trust(false);
      // an interrupted connection is retried by the browser itself; one the server closed or refused is opened again a little later
      if (!closed && source?.readyState === EventSource.CLOSED) timer = window.setTimeout(open, 15_000);
    };
  };
  open();
  const watch = window.setInterval(() => { if (live.connected && Date.now() - heard > QUIET) trust(false); }, 5_000);
  return () => { closed = true; live.connected = false; window.clearTimeout(timer); window.clearInterval(watch); source?.close(); };
}

/** Mounted while a person is signed in. Several changes in a row are answered with one round of questions. */
export function useLiveUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    const waiting = new Set<string>();
    let timer = 0;
    const flush = () => {
      const all = waiting.has("all"), roots = new Set([...waiting].flatMap((topic) => AFFECTED[topic] ?? []));
      waiting.clear();
      void client.invalidateQueries({ predicate: (q) => (all ? q.queryKey[0] !== KEPT : roots.has(String(q.queryKey[0]))) });
    };
    const stop = watchServer((topic) => { waiting.add(topic); window.clearTimeout(timer); timer = window.setTimeout(flush, 150); });
    return () => { window.clearTimeout(timer); stop(); };
  }, [client]);
}
