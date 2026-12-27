/* When somebody else changes the lab's data, the implementation says so and the screens ask again. */
/* With the stand-in server that is another tab of this browser; with a real one it is the server's stream of changes. */
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { forgetEverythingBut, meKey } from "./auth";
import { api, LIVE } from "./client";
import { STREAM_REFUSED } from "./lab-api";

/** With a real server the lab is shared: coming back to the window is a good moment to look at it again. */
export const refetchOnReturn = LIVE;

/**
 * What to ask again after each kind of change: the first part of the query keys. Any other word ("catalog", "all") means everything.
 * "receipts": a step on a delivery or a sample. It can bring alerts, tick off Purchasing's list, and an approved sample brings
 * a material and perhaps a supplier. A change to a material or a file can reach anything, so it has no shorter list.
 */
const AFFECTED: Record<string, string[]> = {
  receipts: ["receipts", "notices", "undo", "expected", "materials", "suppliers"],
};

/** Mounted while a person is signed in. Several changes in a row are answered with one round of questions. */
export function useLiveUpdates() {
  const client = useQueryClient();
  useEffect(() => {
    const waiting = new Set<string>();
    let timer = 0;
    const flush = () => {
      const all = [...waiting].some((topic) => !(topic in AFFECTED)), roots = new Set([...waiting].flatMap((topic) => AFFECTED[topic] ?? []));
      waiting.clear();
      // who is signed in is never asked again because of someone else's work
      void client.invalidateQueries({ predicate: (q) => (all ? q.queryKey[0] !== meKey[0] : roots.has(String(q.queryKey[0]))) });
    };
    let mounted = true;
    // The server will not say what changes any more. If that is because the session has ended, this screen may be one nobody
    // is at: it must not go on showing the lab. No answer (a server that is only restarting) says nothing, and the screen stays.
    const whoIsSignedIn = async () => {
      const who = await api.me().catch(() => undefined);
      if (mounted && who === null) forgetEverythingBut(client, null);
    };
    const stop = api.watch((topic) => {
      if (topic === STREAM_REFUSED) { void whoIsSignedIn(); return; }
      waiting.add(topic); window.clearTimeout(timer); timer = window.setTimeout(flush, 100);
    });
    return () => { mounted = false; window.clearTimeout(timer); stop(); };
  }, [client]);
}
