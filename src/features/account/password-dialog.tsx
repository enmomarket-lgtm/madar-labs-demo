/* Changing one's own password, from the menu under the person's name. */
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Dialog } from "@/components/ui/dialog";
import { Modal, PasswordForm } from "./parts";
import "./strings";

export function PasswordDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Modal title={t("acc.pw.title")} text={t("acc.pw.text")}>
        <PasswordForm id="pw" currentLabel={t("acc.pw.current")} submitLabel={t("acc.pw.submit")} onDone={() => { onOpenChange(false); toast.success(t("acc.pw.done")); }} />
      </Modal>
    </Dialog>
  );
}
