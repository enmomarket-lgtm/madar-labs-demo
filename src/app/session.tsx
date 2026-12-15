/* Who is using the product, in which language and theme.
   With a server, "who" is the person who signed in. In the browser-only demo it is one of six invented people, changed from a menu. */
import { useQueryClient } from "@tanstack/react-query";
import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { meKey, useMe } from "@/api/auth";
import { LIVE } from "@/api/client";
import { request } from "@/api/http-api";
import { useLiveUpdates } from "@/api/live";
import { PEOPLE } from "@/api/seed";
import type { Person, RoleId } from "@/domain/types";
import i18n, { dirOf, type Lang } from "@/i18n";

// the sign-in pages are only ever needed with a server, and then only until the person is in
const SignIn = lazy(() => import("@/features/account/sign-in").then((m) => ({ default: m.SignIn })));
const NewPassword = lazy(() => import("@/features/account/sign-in").then((m) => ({ default: m.NewPassword })));
const SetUpTwoFactor = lazy(() => import("@/features/account/sign-in").then((m) => ({ default: m.SetUpTwoFactor })));

export type Theme = "light" | "dark";
export type ModuleId = "raw" | "existing" | "new";

interface Prefs {
  userId: RoleId;
  lang: Lang;
  theme: Theme;
}
interface Session extends Prefs {
  user: Person;
  dir: "rtl" | "ltr";
  setUser: (id: RoleId) => void;
  setLang: (lang: Lang) => void;
  setTheme: (theme: Theme) => void;
}

const KEY = "madar-labs-prefs-v1";
const isLang = (x: unknown): x is Lang => x === "ar" || x === "fr" || x === "en";

function initialPrefs(): Prefs {
  let saved: Partial<Prefs> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>; } catch { /* first visit */ }
  const asked = new URLSearchParams(window.location.search).get("lang");
  return {
    userId: saved.userId && saved.userId in PEOPLE ? saved.userId : "chem",
    lang: isLang(asked) ? asked : isLang(saved.lang) ? saved.lang : "ar",
    theme: saved.theme === "dark" ? "dark" : "light",
  };
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(initialPrefs);
  const me = useMe();

  useEffect(() => {
    const root = document.documentElement;
    root.lang = prefs.lang;
    root.dir = dirOf(prefs.lang);
    root.classList.toggle("dark", prefs.theme === "dark");
    void i18n.changeLanguage(prefs.lang);
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: nothing to keep */ }
  }, [prefs]);

  const setUser = useCallback((userId: RoleId) => setPrefs((p) => ({ ...p, userId })), []);
  const setLang = useCallback((lang: Lang) => setPrefs((p) => ({ ...p, lang })), []);
  const setTheme = useCallback((theme: Theme) => setPrefs((p) => ({ ...p, theme })), []);

  const user: Person | null = LIVE ? me.data ?? null : PEOPLE[prefs.userId];
  // a message meant for one person is not shown to the next one at the same computer
  const account = user?.uid;
  useEffect(() => { if (LIVE) toast.dismiss(); }, [account]);
  // the server writes this person's e-mail alerts in the language they read the product in, so it is told when that changes
  const qc = useQueryClient(), told = user?.lang, settled = !!user && !user.mustChangePassword;
  useEffect(() => {
    if (!LIVE || !account || !settled || told === prefs.lang) return;
    request<{ user: Person }>("POST", "/auth/prefs", { lang: prefs.lang }).then((r) => qc.setQueryData(meKey, r.user), () => undefined);
  }, [qc, account, settled, told, prefs.lang]);
  const value = useMemo<Session | null>(
    () => (user ? { ...prefs, user, userId: user.id, dir: dirOf(prefs.lang), setUser, setLang, setTheme } : null),
    [prefs, user, setUser, setLang, setTheme],
  );
  // i18next must already speak the right language on the first paint
  if (i18n.language !== prefs.lang) void i18n.changeLanguage(prefs.lang);

  // asking the server who this is: an empty page for a moment, never a flash of the sign-in form to someone who is signed in
  if (LIVE && me.isPending) return <div aria-busy="true" className="h-full" />;
  if (!value) return <Suspense fallback={<div aria-busy="true" className="h-full" />}><SignIn lang={prefs.lang} onLang={setLang} unreachable={me.isError} onRetry={() => void me.refetch()} /></Suspense>;
  // a password chosen by an administrator opens nothing until its owner has replaced it
  if (value.user.mustChangePassword) return <Suspense fallback={<div aria-busy="true" className="h-full" />}><NewPassword user={value.user} lang={prefs.lang} onLang={setLang} /></Suspense>;
  // then, where the server's rule asks it, the authenticator app: the server opens nothing else before it is set up
  if (value.user.mustSetUpTwoFactor) return <Suspense fallback={<div aria-busy="true" className="h-full" />}><SetUpTwoFactor user={value.user} lang={prefs.lang} onLang={setLang} /></Suspense>;
  // with a server, the open screens are told when someone else changes the lab; one stream per person signed in
  return <SessionContext.Provider value={value}>{LIVE ? <LiveUpdates key={value.user.uid} /> : null}{children}</SessionContext.Provider>;
}
function LiveUpdates() { useLiveUpdates(); return null; }

/** The session where there may be none yet: the sign-in pages share their forms with the signed-in screens. */
export const useOptionalSession = (): Session | null => useContext(SessionContext);

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider>");
  return s;
}
