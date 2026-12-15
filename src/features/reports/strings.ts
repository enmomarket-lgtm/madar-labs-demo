/* Wording of the printed summary. Only used with a server; in the demo the export is announced as simulated. */
import { registerStrings } from "@/i18n";

registerStrings({
  en: {
    "p.printHint": "To get a PDF, choose “Save as PDF” as the printer.",
    "p.printedOn": "Printed on {{d}} by {{name}}",
    "p.printFailed": "The summary could not be prepared. Try again.",
  },
  fr: {
    "p.printHint": "Pour obtenir un PDF, choisissez « Enregistrer au format PDF » comme imprimante.",
    "p.printedOn": "Imprimé le {{d}} par {{name}}",
    "p.printFailed": "La synthèse n’a pas pu être préparée. Réessayez.",
  },
  ar: {
    "p.printHint": "للحصول على ملف PDF، اختر «حفظ بتنسيق PDF» بدل الطابعة.",
    "p.printedOn": "طُبع في {{d}} بواسطة {{name}}",
    "p.printFailed": "تعذّر تجهيز الملخّص. حاول مرة أخرى.",
  },
});
