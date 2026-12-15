/* Wording of the certificate's file. Only used with a server; in the demo the attachment is announced as simulated. */
import { registerStrings } from "@/i18n";

registerStrings({
  en: {
    "n.fileHint": "PDF, JPEG or PNG, up to 10 MB.",
    "n.fileType": "This file is not a PDF, a JPEG or a PNG.",
    "n.fileSize": "This file is larger than 10 MB.",
    "n.fileFailed": "The file could not be sent. Try again.",
    "n.fileSending": "Sending…",
    "n.fileWait": "Wait until the certificate has been sent.",
    "s.coaOpen": "Open {{name}} in a new tab",
  },
  fr: {
    "n.fileHint": "PDF, JPEG ou PNG, 10 Mo au plus.",
    "n.fileType": "Ce fichier n’est ni un PDF, ni un JPEG, ni un PNG.",
    "n.fileSize": "Ce fichier dépasse 10 Mo.",
    "n.fileFailed": "Le fichier n’a pas pu être envoyé. Réessayez.",
    "n.fileSending": "Envoi…",
    "n.fileWait": "Attendez la fin de l’envoi du certificat.",
    "s.coaOpen": "Ouvrir {{name}} dans un nouvel onglet",
  },
  ar: {
    "n.fileHint": "PDF أو JPEG أو PNG، بحجم 10 ميغابايت على الأكثر.",
    "n.fileType": "هذا الملف ليس PDF ولا JPEG ولا PNG.",
    "n.fileSize": "حجم هذا الملف أكبر من 10 ميغابايت.",
    "n.fileFailed": "تعذّر إرسال الملف. حاول مرة أخرى.",
    "n.fileSending": "جارٍ الإرسال…",
    "n.fileWait": "انتظر حتى ينتهي إرسال الشهادة.",
    "s.coaOpen": "فتح {{name}} في تبويب جديد",
  },
});
