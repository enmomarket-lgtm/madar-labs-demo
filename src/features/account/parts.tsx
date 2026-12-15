/* Pieces shared by sign-in, the password dialog and the accounts page. */
import { Eye, EyeOff, LoaderCircle, X } from "lucide-react";
import { useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useChangePassword } from "@/api/auth";
import { useOptionalSession } from "@/app/session";
import { ApiError } from "@/api/lab-api";
import { Field, messageId } from "@/components/field";
import { Button } from "@/components/ui/button";
import { DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import "./strings";

/** The server refuses shorter ones, and the commonest ones whatever their length. */
export const PASSWORD_MIN = 12;
/** Inputs and the main button of these forms: tall enough for a finger. */
export const tall = "h-11 text-base md:text-[0.9375rem]";
export const mainBtn = "h-11 rounded-full px-5 text-[0.9375rem] shadow-[0_6px_16px_-8px_var(--primary)]";
export const plainBtn = "h-11 rounded-full border-control bg-card px-4";

const BY_MESSAGE: Record<string, string> = {
  wrong_password: "acc.err.current", same_password: "acc.err.same", password_short: "acc.err.short", username_format: "acc.err.usernameFormat",
  username_taken: "acc.err.usernameTaken", name_taken: "acc.err.nameTaken", own_account: "acc.err.ownAccount", last_admin: "acc.err.lastAdmin", holds_samples: "acc.err.holdsSamples",
  email_format: "acc.err.email", password_common: "acc.err.common", password_long: "acc.err.long", wrong_code: "acc.err.code", code_expired: "acc.err.codeExpired",
  code_locked: "acc.err.codeLocked", password_expired: "acc.err.expired", confirm_needed: "acc.err.confirm", two_factor_required: "acc.tf.required",
  password_change_required: "acc.np.text", no_pending_key: "acc.err.codeExpired",
};
/** The sentence for an answer the server refused. */
export function problemKey(error: unknown): string {
  if (!(error instanceof ApiError)) return "acc.err.other";
  if (error.code === "network") return "acc.err.network";
  if (error.code === "too_many") return error.message === "code_locked" ? "acc.err.codeLocked" : "acc.err.tooMany";
  return BY_MESSAGE[error.message] ?? (error.code === "unauthorized" ? "acc.err.wrong" : "acc.err.other");
}

/** A password field with a way to look at what was typed. */
export function PasswordInput({ className, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  const label = t(shown ? "acc.hide" : "acc.show");
  return (
    <div className="relative">
      <Input {...props} type={shown ? "text" : "password"} autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn(tall, "pe-12", className)} />
      <button type="button" onClick={() => setShown(!shown)} aria-pressed={shown} aria-label={label} title={label}
        className="absolute inset-y-0 end-0 grid w-11 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">
        {shown ? <EyeOff aria-hidden className="size-4.5" /> : <Eye aria-hidden className="size-4.5" />}
      </button>
    </div>
  );
}

export const Busy = () => <LoaderCircle aria-hidden className="size-4 animate-spin" />;

/** The six digits of an authenticator app, or a recovery code: the phone shows digits, and offers the code a message brought. */
export function CodeInput({ className, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  return <Input {...props} type="text" inputMode="text" dir="ltr" autoComplete="one-time-code" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={40}
    className={cn(tall, "num text-start tracking-[0.2em]", className)} />;
}
/** What a person typed as a code, as the server reads it. */
export const cleanCode = (v: string) => v.replace(/[\s-]/g, "");

/** A problem that belongs to the whole form, said right above its button. */
export const FormProblem = ({ children }: { children: ReactNode }) => (children ? <p role="alert" className="rounded-xl bg-bad-soft px-3.5 py-2.5 text-[0.8125rem] font-medium text-bad">{children}</p> : null);

const BLANK = { current: "", next: "", again: "", code: "" };
type Key = keyof typeof BLANK;

/** Replacing one's own password: the current one, then the new one twice. */
export function PasswordForm({ id, currentLabel, submitLabel, onDone, extra, withCode: asked }: {
  id: string; currentLabel: string; submitLabel: string; onDone?: () => void; /** a second button beside the main one */ extra?: ReactNode;
  /** the person's authenticator app is on (outside the session: the page says it; inside: the session does) */ withCode?: boolean;
}) {
  const { t } = useTranslation();
  const change = useChangePassword();
  // with the authenticator app on, the password is changed with a code of it too
  const session = useOptionalSession(), withCode = asked ?? session?.user.twoFactor === true;
  const [form, setForm] = useState(BLANK), [tried, setTried] = useState(false), [refused, setRefused] = useState<unknown>(null);
  const refusedKey = refused ? problemKey(refused) : null;
  const problems: Record<Key, string | undefined> = {
    current: tried && !form.current ? t("acc.err.need") : refusedKey === "acc.err.current" ? t(refusedKey) : undefined,
    next: tried && form.next.length < PASSWORD_MIN ? t("acc.err.short") : refusedKey === "acc.err.same" || refusedKey === "acc.err.short" ? t(refusedKey) : undefined,
    again: tried && form.again !== form.next ? t("acc.err.match") : undefined,
    code: withCode && tried && !cleanCode(form.code) ? t("acc.err.codeNeeded") : refusedKey === "acc.err.code" ? t(refusedKey) : undefined,
  };
  const general = refusedKey && !problems.current && !problems.next && !problems.code ? t(refusedKey) : null;
  const control = (k: Key) => ({
    id: `${id}-${k}`, name: k, value: form[k], "aria-invalid": !!problems[k] || undefined, "aria-describedby": messageId(`${id}-${k}`, problems[k] || (k === "next" ? "hint" : undefined)),
    onChange: (e: { target: { value: string } }) => { setForm({ ...form, [k]: e.target.value }); setRefused(null); },
  });
  const focus = (form: HTMLFormElement, k: Key) => form.querySelector<HTMLElement>(`#${id}-${k}`)?.focus();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    setTried(true);
    const first: Key | null = !form.current ? "current" : form.next.length < PASSWORD_MIN ? "next" : form.again !== form.next ? "again" : withCode && !cleanCode(form.code) ? "code" : null;
    if (first) { focus(el, first); return; }
    change.mutate({ current: form.current, next: form.next, ...(withCode ? { code: cleanCode(form.code) } : {}) }, {
      onSuccess: () => { setForm(BLANK); setTried(false); onDone?.(); },
      onError: (error) => { setRefused(error); const key = problemKey(error); focus(el, key === "acc.err.current" ? "current" : key === "acc.err.code" ? "code" : "next"); },
    });
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field id={`${id}-current`} label={currentLabel} error={problems.current}><PasswordInput autoComplete="current-password" {...control("current")} /></Field>
      <Field id={`${id}-next`} label={t("acc.np.next")} error={problems.next} hint={t("acc.np.hint")}><PasswordInput autoComplete="new-password" {...control("next")} /></Field>
      <Field id={`${id}-again`} label={t("acc.np.again")} error={problems.again}><PasswordInput autoComplete="new-password" {...control("again")} /></Field>
      {withCode ? <Field id={`${id}-code`} label={t("acc.code.label")} error={problems.code}><CodeInput {...control("code")} /></Field> : null}
      <FormProblem>{general}</FormProblem>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={change.isPending} className={cn(mainBtn, "flex-1")}>{change.isPending ? <Busy /> : null}{submitLabel}</Button>
        {extra}
      </div>
    </form>
  );
}

/** A dialog with a title, one sentence under it, and a close button. */
export function Modal({ title, text, className, children, ...props }: { title: string; text?: ReactNode } & Omit<ComponentProps<typeof DialogContent>, "title">) {
  const { t } = useTranslation();
  return (
    <DialogContent showCloseButton={false} className={cn("max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto rounded-[18px] p-0 sm:max-w-md", className)}
      // typing starts in the first field, not on the close button above it
      onOpenAutoFocus={(e) => { const first = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("input, select, textarea"); if (first) { e.preventDefault(); first.focus(); } }}
      {...props}>
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <DialogHeader className="min-w-0 flex-1 gap-1">
          <DialogTitle className="text-lg leading-snug font-bold">{title}</DialogTitle>
          {text ? <DialogDescription>{text}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <DialogClose asChild><Button type="button" variant="ghost" size="icon" className="flex-none rounded-full" aria-label={t("dlg.close")} title={t("dlg.close")}><X aria-hidden /></Button></DialogClose>
      </div>
      <div className="px-5 pb-5">{children}</div>
    </DialogContent>
  );
}
