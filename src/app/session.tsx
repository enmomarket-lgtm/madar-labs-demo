/* Who is using the program, in which language and theme. "Who" comes from the server; the rest is kept in this browser. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useBecome, useDemoPeople, useMe } from "@/api/auth";
import { useLookups } from "@/api/hooks";
import { useLiveUpdates } from "@/api/live";
import type { Person } from "@/domain/types";
// Part of the first load, small as it is: it must also come up in a window left open while a new version was put on the server,
// when a part asked for only then would no longer be there.
import { SignIn } from "@/features/account/sign-in";
import i18n, { dirOf, type Lang } from "@/i18n";

export type Theme = "light" | "dark";
export type ModuleId = "raw" | "existing" | "new";

interface Prefs {
  lang: Lang;
  theme: Theme;
}
interface Session extends Prefs {
  user: Person;
  dir: "rtl" | "ltr";
  /** Demo only: the people one can be. Empty where there are accounts: there a person signs out and another signs in. */
  people: Person[];
  /** Demo only: be another of its people. */
  setUser: (person: Person) => void;
  setLang: (lang: Lang) => void;
  setTheme: (theme: Theme) => void;
}

const KEY = "madar-labs-prefs-v1";
const isLang = (x: unknown): x is Lang => x === "ar" || x === "fr" || x === "en";

function initialPrefs(): Prefs {
  let saved: Partial<Prefs> = {};
  // a stored "null" or a bare word is no preference at all: the page must still open
  try { const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}"); if (kept && typeof kept === "object") saved = kept as Partial<Prefs>; } catch { /* first visit */ }
  const asked = new URLSearchParams(window.location.search).get("lang");
  return {
    lang: isLang(asked) ? asked : isLang(saved.lang) ? saved.lang : "ar",
    theme: saved.theme === "dark" ? "dark" : "light",
  };
}

const SessionContext = createContext<Session | null>(null);
const NOBODY: Person[] = [];

/** Mounted only while someone is signed in: what others change is then asked for again. */
function Live({ children }: { children: ReactNode }) {
  useLiveUpdates();
  // the short lists of the forms are asked for at once, so a form never opens without them
  useLookups();
  return children;
}

/** The app is drawn only once it is known who is there. Nobody: the sign-in page, and nothing of the lab is asked for. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(initialPrefs);
  const me = useMe(), demo = useDemoPeople(), setUser = useBecome();

  useEffect(() => {
    const root = document.documentElement;
    root.lang = prefs.lang;
    root.dir = dirOf(prefs.lang);
    root.classList.toggle("dark", prefs.theme === "dark");
    void i18n.changeLanguage(prefs.lang);
    try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch { /* private mode: nothing to keep */ }
  }, [prefs]);

  const setLang = useCallback((lang: Lang) => setPrefs((p) => ({ ...p, lang })), []);
  const setTheme = useCallback((theme: Theme) => setPrefs((p) => ({ ...p, theme })), []);

  // whether this is the demo could not be asked: then it is not, and the person is not kept waiting
  const user = me.data ?? null, people = demo.data ?? (demo.isError ? NOBODY : undefined);
  const value = useMemo<Session | null>(
    () => (user && people ? { ...prefs, user, people, dir: dirOf(prefs.lang), setUser, setLang, setTheme } : null),
    [prefs, user, people, setUser, setLang, setTheme],
  );
  // i18next must already speak the right language on the first paint
  if (i18n.language !== prefs.lang) void i18n.changeLanguage(prefs.lang);
  // "who is signed in?" got no answer; while it is asked again the page that says so stays, with the keyboard where it was
  const unreachable = me.isError || (me.isPending && me.errorUpdateCount > 0);
  // the questions are on their way: nothing yet, rather than a page that would be taken away again
  if ((me.isPending && !unreachable) || (user && demo.isPending)) return <div id="session-wait" aria-busy="true" className="min-h-dvh" />;
  if (!value) return <SignIn lang={prefs.lang} onLang={setLang} unreachable={unreachable} retrying={unreachable && me.isFetching} tries={me.errorUpdateCount} onRetry={() => void me.refetch()} />;
  return <SessionContext.Provider value={value}><Live>{children}</Live></SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider>");
  return s;
}
