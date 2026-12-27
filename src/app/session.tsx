/* Who is using the demo, in which language and theme. In the product, "who" comes from sign-in. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { PEOPLE } from "@/api/seed";
import type { Person, RoleId } from "@/domain/types";
import i18n, { dirOf, type Lang } from "@/i18n";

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
  // a stored "null" or a bare word is no preference at all: the page must still open
  try { const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}"); if (kept && typeof kept === "object") saved = kept as Partial<Prefs>; } catch { /* first visit */ }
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

  const value = useMemo<Session>(
    () => ({ ...prefs, user: PEOPLE[prefs.userId], dir: dirOf(prefs.lang), setUser, setLang, setTheme }),
    [prefs, setUser, setLang, setTheme],
  );
  // i18next must already speak the right language on the first paint
  if (i18n.language !== prefs.lang) void i18n.changeLanguage(prefs.lang);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside <SessionProvider>");
  return s;
}
