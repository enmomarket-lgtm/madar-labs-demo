import { MutationCache, notifyManager, QueryCache, QueryClient, QueryClientProvider, useQueryClient, type Query } from "@tanstack/react-query";
import { RotateCw, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { forgetEverythingBut, meKey } from "@/api/auth";
import { NOT_KEPT } from "@/api/dataset";
import { codeOf, problemKey } from "@/api/errors";
import { refetchOnReturn } from "@/api/live";
import { SessionProvider, useSession } from "@/app/session";
import { Button } from "@/components/ui/button";
import { DirectionProvider } from "@/components/ui/direction";
import { Toaster } from "@/components/ui/sonner";
import i18n from "@/i18n";
import { focusSoon } from "@/lib/focus";
import { useIsPhone } from "@/lib/use-screen";

/** A list some screen is showing that could not be loaded, or could not be brought up to date. A session that has ended is not that: it leads to the sign-in page. */
const failed = (q: Query) => q.state.status === "error" && q.getObserversCount() > 0 && q.queryKey[0] !== meKey[0] && codeOf(q.state.error) !== "unauthorized";

/** Said once for the whole window, whatever the screen: what is shown is missing or may be out of date, and a way to ask again. */
function DataProblem() {
  const { t } = useTranslation(), client = useQueryClient(), cache = client.getQueryCache();
  const error = useSyncExternalStore(
    useCallback((onChange: () => void) => cache.subscribe(notifyManager.batchCalls(onChange)), [cache]),
    () => cache.findAll({ predicate: failed })[0]?.state.error ?? null,
  );
  // Asked again from here: the message stays as it is, with the keyboard on its button, until there is an answer.
  const [asked, setAsked] = useState<unknown>(null), [tries, setTries] = useState(0), button = useRef<HTMLButtonElement>(null);
  const shown = error ?? asked;
  if (!shown) return null;
  const retry = () => {
    if (asked) return;
    setAsked(shown);
    void client.refetchQueries({ predicate: failed }).finally(() => {
      setAsked(null);
      setTries((n) => n + 1);
      // Loaded, and the message with its button is gone: the keyboard goes on to what was loaded,
      // unless the person has gone somewhere else meanwhile.
      if (!cache.findAll({ predicate: failed }).length) focusSoon("content", 0, button.current);
    });
  };
  return (
    <div className="fixed inset-x-3 top-3 z-[60] mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-3 rounded-2xl border border-bad/30 bg-card py-2 ps-4 pe-2 text-sm shadow-panel">
      <TriangleAlert aria-hidden className="size-4.5 shrink-0 text-bad" />
      {/* Put on the page anew after each try that failed: a screen reader reads what arrives, not what stays. The button is not part of it, so it keeps the keyboard. */}
      <p key={tries} role="alert" className="min-w-0"><b className="font-semibold">{t("err.data.title")}</b> {t(problemKey(shown, true))}</p>
      <Button ref={button} type="button" size="sm" variant="outline" className="shrink-0 rounded-full aria-disabled:opacity-60 max-md:h-11" aria-disabled={!!asked || undefined} onClick={retry}><RotateCw aria-hidden className={asked ? "animate-spin motion-reduce:animate-none" : undefined} />{t("err.data.retry")}</Button>
    </div>
  );
}

function Chrome({ children }: { children: ReactNode }) {
  const { dir, theme } = useSession();
  const phone = useIsPhone();
  // The lab's own list lives in this browser. If the browser will not keep it, the person must know before they enter more: it stays until closed.
  useEffect(() => {
    const say = () => toast.error(i18n.t("data.notKept"), { id: "not-kept", duration: Infinity, closeButton: true });
    window.addEventListener(NOT_KEPT, say);
    return () => window.removeEventListener(NOT_KEPT, say);
  }, []);
  return (
    <DirectionProvider dir={dir}>
      <DataProblem />
      {children}
      {/* in the middle, so a message never covers the main button of a page; on a phone that button is at the bottom, so the message is at the top */}
      <Toaster theme={theme} dir={dir} position={phone ? "top-center" : "bottom-center"} />
    </DirectionProvider>
  );
}

export function createClient(): QueryClient {
  // nobody is signed in any more (a long silence, or the account was switched off): the sign-in page, with nothing of the lab left on screen
  const signedOut = () => forgetEverythingBut(client, null);
  const client: QueryClient = new QueryClient({
    // with a server the lab is shared: coming back to the window is a good moment to look at it again
    // networkMode: a request is always tried. Left to the library, a browser that says it is offline would keep every list waiting
    // for ever with nothing said; this way the demo, whose data is in the browser, still opens, and a server out of reach is told.
    // refetchOnReconnect: the library leaves it off once requests are always tried; a list that failed loads by itself when the line is back.
    defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: refetchOnReturn, refetchOnReconnect: true, retry: false, networkMode: "always" }, mutations: { networkMode: "always" } },
    queryCache: new QueryCache({ onError: (error, query) => { if (codeOf(error) === "unauthorized" && query.queryKey[0] !== meKey[0]) signedOut(); } }),
    mutationCache: new MutationCache({
      onError: (error, _sent, _context, mutation) => {
        // sent by someone who has since signed out: its answer is no business of whoever is here now
        if (!(client.getMutationCache().getAll() as unknown[]).includes(mutation)) return;
        const code = codeOf(error);
        if (code === "unauthorized") { signedOut(); return; }
        // someone else changed it meanwhile: show what is there now
        if (code === "conflict") void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] });
        // any change that fails says so, and why, whatever screen it came from (a form that says it beside its own field asks for quiet)
        if (!mutation.meta?.quiet) toast.error(i18n.t(problemKey(error)), { id: "failed" });
      },
    }),
  });
  return client;
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(createClient);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider><Chrome>{children}</Chrome></SessionProvider>
    </QueryClientProvider>
  );
}
