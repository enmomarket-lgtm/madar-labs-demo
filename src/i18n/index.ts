import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "./locales/ar.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";

export type Lang = "ar" | "fr" | "en";
export const LANGS: { id: Lang; label: string; dir: "rtl" | "ltr" }[] = [
  { id: "ar", label: "العربية", dir: "rtl" },
  { id: "fr", label: "Français", dir: "ltr" },
  { id: "en", label: "English", dir: "ltr" },
];
export const dirOf = (lang: Lang) => (lang === "ar" ? "rtl" : "ltr");

// Keys are flat ("w.th.test"), so the dot is not a separator.
void i18n.use(initReactI18next).init({
  resources: { ar: { translation: ar }, fr: { translation: fr }, en: { translation: en } },
  lng: "ar",
  fallbackLng: "en",
  keySeparator: false,
  nsSeparator: false,
  // React escapes the text itself. In Arabic each value is isolated, so "12 500 kg" keeps its order inside the sentence.
  interpolation: { escapeValue: true, escape: (value: string) => (dirOf(i18n.language as Lang) === "rtl" && !/^\d+$/.test(value) ? `\u2068${value}\u2069` : value) },
  returnNull: false,
});

/** A feature adds the wording it owns: `registerStrings({ en: {...}, fr: {...}, ar: {...} })`. */
export function registerStrings(strings: Record<Lang, Record<string, string>>) {
  (Object.keys(strings) as Lang[]).forEach((lang) => i18n.addResourceBundle(lang, "translation", strings[lang], true, true));
}

export default i18n;
