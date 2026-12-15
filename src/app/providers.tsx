import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { meKey } from "@/api/auth";
import { LIVE } from "@/api/client";
import { HELD_BACK, SIGNED_OUT } from "@/api/http-api";
import { SessionProvider, useSession } from "@/app/session";
import { DirectionProvider } from "@/components/ui/direction";
import { Toaster } from "@/components/ui/sonner";
import i18n from "@/i18n";
import { useIsPhone } from "@/lib/use-screen";

function Chrome({ children }: { children: ReactNode }) {
  const { dir, theme } = useSession();
  const phone = useIsPhone();
  return (
    <DirectionProvider dir={dir}>
      {children}
      {/* in the middle, so a message never covers the main button of a page; on a phone that button is at the bottom, so the message is at the top */}
      <Toaster theme={theme} dir={dir} position={phone ? "top-center" : "bottom-center"} />
    </DirectionProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({
    // with a server, coming back to the window is a good moment to look at the lab again
    defaultOptions: { queries: { staleTime: 5_000, refetchOnWindowFocus: LIVE, retry: false } },
    // any change that fails says so, whatever screen it came from
    // (a form that says what went wrong beside its own field asks for quiet)
    mutationCache: new MutationCache({ onError: (_error, _sent, _context, mutation) => { if (!mutation.meta?.quiet) toast.error(i18n.t("toast.failed"), { id: "failed" }); } }),
  }));
  // the demo data changed in another tab (two people side by side): show it here too
  useEffect(() => {
    const changed = (e: StorageEvent) => { if (e.key?.startsWith("madar-labs-db")) void client.invalidateQueries(); };
    // the session ended (a long silence, or the account was switched off): back to the sign-in page, with nothing of the lab left on screen
    const out = () => { client.removeQueries({ predicate: (q) => q.queryKey[0] !== meKey[0] }); client.setQueryData(meKey, null); };
    const ask = () => void client.invalidateQueries({ queryKey: meKey });
    window.addEventListener("storage", changed);
    window.addEventListener(SIGNED_OUT, out);
    window.addEventListener(HELD_BACK, ask);
    return () => { window.removeEventListener("storage", changed); window.removeEventListener(SIGNED_OUT, out); window.removeEventListener(HELD_BACK, ask); };
  }, [client]);
  return (
    <QueryClientProvider client={client}>
      <SessionProvider><Chrome>{children}</Chrome></SessionProvider>
    </QueryClientProvider>
  );
}
