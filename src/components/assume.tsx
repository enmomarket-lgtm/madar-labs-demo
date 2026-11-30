/* A quiet "≈" beside anything the client has not confirmed first-hand. It opens the note and the number of the open question. */
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import notes from "./assumptions.json";

export type AssumptionId = keyof typeof notes;

export function Assume({ id }: { id: AssumptionId }) {
  const { t, i18n } = useTranslation();
  const note = notes[id], lang = i18n.language === "fr" || i18n.language === "en" ? i18n.language : "ar";
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" data-assume={id} aria-label={`${t("assume.label")} (${note.q})`} title={t("assume.title")}
          className="inline-grid size-6 flex-none place-items-center rounded-full bg-warn-soft align-middle text-[0.8125rem] leading-none font-bold text-warn outline-none hover:ring-2 hover:ring-warn-mark/40 focus-visible:ring-3 focus-visible:ring-ring/50">≈</button>
      </PopoverTrigger>
      <PopoverContent role="note" align="start" className="w-80 text-sm leading-relaxed font-normal">
        <strong className="mb-1 block font-semibold">{t("assume.title")} · <bdi>{note.q}</bdi></strong>
        {note[lang]}
      </PopoverContent>
    </Popover>
  );
}
