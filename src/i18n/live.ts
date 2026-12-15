/* With a server, three sentences stop being a simulation: the warehouse and Purchasing really are told, by an alert in the product. */
import { registerStrings } from "@/i18n";

if (import.meta.env.VITE_API === "http") registerStrings({
  en: {
    "f.sent": "Warehouse and Purchasing were told the decision at {{t}}",
    "log.informed": "Warehouse and Purchasing were told the decision",
    "log.informedWhy": "Warehouse was told the decision; Purchasing was told the decision and its reason",
  },
  fr: {
    "f.sent": "Décision transmise au magasin et aux Achats à {{t}}",
    "log.informed": "Décision transmise au magasin et aux Achats",
    "log.informedWhy": "Décision transmise au magasin ; décision et raison transmises aux Achats",
  },
  ar: {
    "f.sent": "أُبلغت المخازن والمشتريات بالقرار الساعة {{t}}",
    "log.informed": "أُبلغت المخازن والمشتريات بالقرار",
    "log.informedWhy": "أُبلغت المخازن بالقرار، والمشتريات بالقرار وسببه",
  },
});
