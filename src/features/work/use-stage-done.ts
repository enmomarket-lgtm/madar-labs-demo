/* A stage is finished: the item leaves this person's list, the next one opens, and the step can be undone. */
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { useUndo } from "@/api/hooks";
import { sortQueue } from "@/domain/queues";
import type { Receipt } from "@/domain/types";
import { focusSoon } from "@/lib/focus";
import { useIsNarrow } from "@/lib/use-screen";

/** `stay`: the record stays open after the step, for a page that is not a work list. */
export function useStageDone(todo: Receipt[], stay = false) {
  const { t } = useTranslation(), navigate = useNavigate(), undo = useUndo(), narrow = useIsNarrow();
  return (message: string, doneId: string, gone: string[] = [doneId]) => {
    if (!stay) {
      const next = sortQueue("todo", todo.filter((r) => !gone.includes(r.id)))[0];
      void navigate(next && !narrow ? `/raw/work/${next.id}` : "/raw/work");
    }
    // the button that was pressed is gone: reading continues at the next record, or at the page
    focusSoon(() => document.getElementById("detail-title") ?? document.getElementById("content"), 120);
    // the lots of a delivery become one record again when the check is undone, so the address comes from the answer
    const takeBack = () => void undo.mutateAsync(doneId).then((r) => { if (!stay) void navigate(`/raw/work/${r.id}`); }).catch(() => undefined);
    toast(message, { id: "stage", duration: 10_000, action: { label: t("f.undo"), onClick: takeBack } });
  };
}
