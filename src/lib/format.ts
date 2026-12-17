/** Dates are shown day first, the way the lab writes them. */
const two = (n: number) => String(n).padStart(2, "0");

export const formatDate = (t: number | null | undefined) => {
  if (!t) return "—";
  const d = new Date(t);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
};
export const formatDayMonth = (t: number) => formatDate(t).slice(0, 5);
export const formatTime = (t: number) => { const d = new Date(t); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export const formatStamp = (t: number) => `${formatDayMonth(t)} ${formatTime(t)}`;
/** The time for something that happened today, the day and month otherwise. */
export const formatWhen = (t: number) => (new Date(t).toDateString() === new Date().toDateString() ? formatTime(t) : formatDayMonth(t));

export const initialsOf = (name: string) => name.replace(/[^A-Z]/g, "").slice(0, 2) || name.slice(0, 2).toUpperCase();
/** Case- and accent-insensitive text for searching. */
export const normalize = (s: string) => s.replace(/\u00a0/g, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A result as it is read: a descriptive test keeps "ok" or "nok", which nobody should see. */
export const resultWord = (t: (key: string) => string, value: string) => (value === "ok" ? t("w.conform") : value === "nok" ? t("w.notConform") : value);
