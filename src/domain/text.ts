/** Case- and accent-insensitive text for searching: "Océane" and "oceane" are the same word. */
export const normalize = (s: string) => s.replace(/\u00a0/g, " ").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
