/* One form field: label, the control, then a hint, a warning or an error right under it. */
import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

/** Put on the control: `aria-describedby={messageId(id, !!error)}`. */
export const messageId = (id: string, has: boolean | string | undefined) => (has ? `${id}-msg` : undefined);

export function FieldMessage({ id, error, warning, hint, className }: { id?: string; error?: string; warning?: string; hint?: string; className?: string }) {
  if (error) return <p id={id} role="alert" className={cn("flex items-center gap-1 text-[0.8125rem] font-medium text-bad", className)}><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{error}</p>;
  if (warning) return <p id={id} className={cn("flex items-center gap-1 text-[0.8125rem] font-medium text-warn", className)}><TriangleAlert aria-hidden className="size-3.5 shrink-0" />{warning}</p>;
  if (hint) return <p id={id} className={cn("text-[0.8125rem] text-muted-foreground", className)}>{hint}</p>;
  return null;
}

interface Props {
  id: string;
  label: ReactNode;
  optional?: boolean;
  hint?: string;
  error?: string;
  warning?: string;
  /** "≈" marks for assumed points, shown beside the label */
  marks?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Field({ id, label, optional, hint, error, warning, marks, className, children }: Props) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="text-[0.8125rem] font-medium text-ink-2">{label}{optional ? <span className="font-normal text-muted-foreground"> · {t("form.optional")}</span> : null}</label>
        {marks}
      </div>
      {children}
      <FieldMessage id={`${id}-msg`} error={error} warning={warning} hint={hint} />
    </div>
  );
}

/** A native select that looks like the other inputs. Used in dense tables and forms. */
export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return <select className={cn("h-9 w-full min-w-0 rounded-lg border border-input bg-card px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20", className)} {...props} />;
}
