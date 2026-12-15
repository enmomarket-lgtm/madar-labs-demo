/* Accounts: who can sign in, and as what. For administrators, and only with a server. */
import { BellOff, CircleCheck, KeyRound, Mail, MailX, Pencil, Send, ShieldCheck, ShieldOff, Smartphone, TriangleAlert, UserPlus, Users } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAccounts, useCreateAccount, useMailStatus, useMailTest, useResetPassword, useResetTwoFactor, useUpdateAccount } from "@/api/auth";
import type { Account } from "@/api/lab-api";
import { PEOPLE, ROLE_ORDER } from "@/api/seed";
import { Card, PageLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Field, messageId, NativeSelect } from "@/components/field";
import { Code, EmptyState, PersonAvatar } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import type { RoleId } from "@/domain/types";
import { formatStamp, initialsOf } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Busy, FormProblem, mainBtn, Modal, PASSWORD_MIN, PasswordInput, plainBtn, problemKey, tall } from "./parts";
import "./strings";
import { ConfirmIdentity } from "./two-factor";

/** A refusal of the form, or, when the server wants the administrator to prove it is them again, the fields for that. */
function Refusal({ refused, form, children }: { refused: string | null; form: React.RefObject<HTMLFormElement | null>; children: React.ReactNode }) {
  return refused === "acc.err.confirm" ? <ConfirmIdentity onConfirmed={() => form.current?.requestSubmit()} /> : <FormProblem>{children}</FormProblem>;
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{2,31}$/;
/** An address a letter can be sent to; the server checks it the same way. */
const EMAIL = /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]{2,}$/;
const badEmail = (v: string) => !!v.trim() && !EMAIL.test(v.trim());

/** Where this person's alerts are also sent. Optional: without an address, alerts stay in the product. */
function EmailField({ id, value, error, onChange }: { id: string; value: string; error?: string; onChange: (v: string) => void }) {
  const { t } = useTranslation();
  return (
    <Field id={id} label={t("acc.f.email")} optional hint={t("acc.f.emailHint")} error={error}>
      <Input id={id} name="email" type="email" inputMode="email" dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn(tall, "text-start")}
        value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error || undefined} aria-describedby={messageId(id, true)} />
    </Field>
  );
}
const roleKey = (id: RoleId) => "role." + PEOPLE[id].role;
const smallBtn = "h-9 rounded-full border-control bg-card px-3.5 max-md:h-11";
const pill = "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium";

function RoleSelect({ id, value, disabled, onChange }: { id: string; value: RoleId; disabled?: boolean; onChange: (role: RoleId) => void }) {
  const { t } = useTranslation();
  return <NativeSelect id={id} className={tall} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as RoleId)}>{ROLE_ORDER.map((r) => <option key={r} value={r}>{t(roleKey(r))}</option>)}</NativeSelect>;
}

/** A yes or no with its consequence said under it. */
function Toggle({ id, label, hint, checked, disabled, onChange }: { id: string; label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <div className="flex items-start gap-3">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-hint`} className="mt-0.5" />
      <div className="min-w-0 flex-1"><label htmlFor={id} className="font-medium">{label}</label><p id={`${id}-hint`} className="text-[0.8125rem] text-muted-foreground">{hint}</p></div>
    </div>
  );
}

const Buttons = ({ busy, label, onCancel }: { busy: boolean; label: string; onCancel: () => void }) => {
  const { t } = useTranslation();
  return (
    <div className="mt-1 flex flex-wrap-reverse justify-end gap-2">
      <Button type="button" variant="outline" className={plainBtn} onClick={onCancel}>{t("acc.cancel")}</Button>
      <Button type="submit" disabled={busy} className={mainBtn}>{busy ? <Busy /> : null}{label}</Button>
    </div>
  );
};

const BLANK = { name: "", username: "", role: "chem" as RoleId, admin: false, password: "", email: "" };

function NewAccount({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const create = useCreateAccount(), formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState(BLANK), [tried, setTried] = useState(false);
  const refused = create.isError ? problemKey(create.error) : null;
  const problems = {
    name: tried && !form.name.trim() ? t("acc.err.need") : refused === "acc.err.nameTaken" ? t(refused) : undefined,
    username: tried && !USERNAME.test(form.username.trim().toLowerCase()) ? t("acc.err.usernameFormat") : refused === "acc.err.usernameTaken" || refused === "acc.err.usernameFormat" ? t(refused) : undefined,
    password: tried && form.password.length < PASSWORD_MIN ? t("acc.err.short") : refused === "acc.err.short" ? t(refused) : undefined,
    email: (tried && badEmail(form.email)) || refused === "acc.err.email" ? t("acc.err.email") : undefined,
  };
  const general = refused && !problems.name && !problems.username && !problems.password && !problems.email ? t(refused) : null;
  const set = <K extends keyof typeof BLANK>(k: K, v: (typeof BLANK)[K]) => { setForm({ ...form, [k]: v }); if (create.isError) create.reset(); };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget, focus = (k: string) => el.querySelector<HTMLElement>(`#na-${k}`)?.focus();
    setTried(true);
    const name = form.name.trim(), username = form.username.trim().toLowerCase();
    const first = !name ? "name" : !USERNAME.test(username) ? "username" : badEmail(form.email) ? "email" : form.password.length < PASSWORD_MIN ? "password" : null;
    if (first) { focus(first); return; }
    create.mutate({ ...form, name, username, email: form.email.trim() }, {
      onSuccess: (a) => { toast.success(t("acc.new.done", { name: a.name })); onClose(); },
      onError: (error) => { const key = problemKey(error); focus(key === "acc.err.nameTaken" ? "name" : key === "acc.err.short" ? "password" : key === "acc.err.email" ? "email" : "username"); },
    });
  };
  return (
    <Modal title={t("acc.new.title")} text={t("acc.new.text")}>
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="na-name" label={t("acc.f.name")} hint={t("acc.f.nameHint")} error={problems.name}>
          <Input id="na-name" name="name" dir="auto" autoComplete="off" autoCorrect="off" spellCheck={false} className={tall} value={form.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!problems.name || undefined} aria-describedby={messageId("na-name", true)} />
        </Field>
        <Field id="na-username" label={t("acc.f.username")} hint={t("acc.f.usernameHint")} error={problems.username}>
          <Input id="na-username" name="new-username" dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} className={cn(tall, "text-start")} value={form.username} onChange={(e) => set("username", e.target.value)} aria-invalid={!!problems.username || undefined} aria-describedby={messageId("na-username", true)} />
        </Field>
        <Field id="na-role" label={t("acc.f.role")}><RoleSelect id="na-role" value={form.role} onChange={(r) => set("role", r)} /></Field>
        <Toggle id="na-admin" label={t("acc.f.admin")} hint={t("acc.f.adminHint")} checked={form.admin} onChange={(on) => set("admin", on)} />
        <EmailField id="na-email" value={form.email} error={problems.email} onChange={(v) => set("email", v)} />
        <Field id="na-password" label={t("acc.f.password")} hint={t("acc.f.passwordHint")} error={problems.password}>
          <PasswordInput id="na-password" name="new-password" autoComplete="new-password" value={form.password} onChange={(e) => set("password", e.target.value)} aria-invalid={!!problems.password || undefined} aria-describedby={messageId("na-password", true)} />
        </Field>
        <Refusal refused={refused} form={formRef}>{general}</Refusal>
        <Buttons busy={create.isPending} label={t("acc.new.submit")} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function EditAccount({ account: a, own, mailOn, onClose }: { account: Account; /** the administrator's own account */ own: boolean; /** the server sends e-mail */ mailOn: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const update = useUpdateAccount(), test = useMailTest(), formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState({ name: a.name, role: a.role, admin: a.admin, active: a.active, email: a.email ?? "", emailAlerts: a.emailAlerts }), [tried, setTried] = useState(false);
  const refused = update.isError ? problemKey(update.error) : null;
  const nameProblem = tried && !form.name.trim() ? t("acc.err.need") : refused === "acc.err.nameTaken" ? t(refused) : undefined;
  const emailProblem = (tried && badEmail(form.email)) || refused === "acc.err.email" ? t("acc.err.email") : undefined;
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => { setForm({ ...form, [k]: v }); if (update.isError) update.reset(); if (k === "email") test.reset(); };
  const address = form.email.trim();
  /** The test goes to the address the server holds, so one that was just typed is saved first. */
  const saved = !!a.email && address.toLowerCase() === a.email;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    setTried(true);
    const first = !form.name.trim() ? "name" : badEmail(form.email) ? "email" : null;
    if (first) { el.querySelector<HTMLElement>(`#ea-${first}`)?.focus(); return; }
    update.mutate({ uid: a.uid, change: { ...form, name: form.name.trim(), email: address } }, {
      onSuccess: () => { toast.success(t("acc.edit.done")); onClose(); },
      onError: (error) => { if (problemKey(error) === "acc.err.email") el.querySelector<HTMLElement>("#ea-email")?.focus(); },
    });
  };
  return (
    <Modal title={t("acc.edit.title")} text={<Code>{a.username}</Code>}>
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="ea-name" label={t("acc.f.name")} hint={t("acc.f.nameHint")} error={nameProblem}>
          <Input id="ea-name" name="name" dir="auto" autoComplete="off" autoCorrect="off" spellCheck={false} className={tall} value={form.name} onChange={(e) => set("name", e.target.value)} aria-invalid={!!nameProblem || undefined} aria-describedby={messageId("ea-name", true)} />
        </Field>
        {/* one's own role is changed by another administrator: nobody gives themselves the lab's results, or takes their own away */}
        <Field id="ea-role" label={t("acc.f.role")} hint={own ? t("acc.err.ownAccount") : undefined}><RoleSelect id="ea-role" value={form.role} disabled={own} onChange={(r) => set("role", r)} /></Field>
        {/* nobody locks themselves out: these two belong to another administrator */}
        <Toggle id="ea-admin" label={t("acc.f.admin")} hint={own ? t("acc.err.ownAccount") : t("acc.f.adminHint")} checked={form.admin} disabled={own} onChange={(on) => set("admin", on)} />
        <Toggle id="ea-active" label={t("acc.f.active")} hint={own ? t("acc.err.ownAccount") : t("acc.f.activeHint")} checked={form.active} disabled={own} onChange={(on) => set("active", on)} />
        <EmailField id="ea-email" value={form.email} error={emailProblem} onChange={(v) => set("email", v)} />
        <Toggle id="ea-mail" label={t("acc.f.emailAlerts")} hint={address ? t("acc.f.emailAlertsHint") : t("acc.f.emailAlertsNone")} checked={!!address && form.emailAlerts} disabled={!address} onChange={(on) => set("emailAlerts", on)} />
        {mailOn && address ? (
          <div className="flex flex-col items-start gap-1.5">
            <Button type="button" variant="outline" className={smallBtn} disabled={!saved || test.isPending} onClick={() => test.mutate(a.uid)}>{test.isPending ? <Busy /> : <Send aria-hidden />}{t("acc.mail.test")}</Button>
            <p role="status" className={cn("text-[0.8125rem]", test.data && !test.data.ok || test.isError ? "font-medium text-bad" : "text-muted-foreground")}>
              {!saved ? t("acc.mail.testSave")
                : test.isError ? t(problemKey(test.error))
                : test.data ? (test.data.ok ? <span className="inline-flex items-center gap-1 font-medium text-ok"><CircleCheck aria-hidden className="size-3.5" />{t("acc.mail.testOk", { to: test.data.to })}</span> : t("acc.mail.testFail", { why: test.data.why }))
                : null}
            </p>
          </div>
        ) : null}
        <Refusal refused={refused} form={formRef}>{refused && !nameProblem && !emailProblem ? t(refused) : null}</Refusal>
        <Buttons busy={update.isPending} label={t("acc.edit.submit")} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function ResetPassword({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useTranslation();
  const reset = useResetPassword(), formRef = useRef<HTMLFormElement>(null);
  const [password, setPassword] = useState(""), [tried, setTried] = useState(false);
  const short = tried && password.length < PASSWORD_MIN;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    setTried(true);
    if (password.length < PASSWORD_MIN) { el.querySelector<HTMLElement>("#rp-password")?.focus(); return; }
    reset.mutate({ uid: a.uid, password }, { onSuccess: () => { toast.success(t("acc.reset.done", { name: a.name })); onClose(); } });
  };
  return (
    <Modal title={t("acc.pg.resetOf", { name: a.name })} text={t("acc.reset.text")}>
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="rp-password" label={t("acc.pg.reset")} hint={t("acc.f.passwordHint")} error={short ? t("acc.err.short") : undefined}>
          <PasswordInput id="rp-password" name="new-password" autoComplete="new-password" value={password} onChange={(e) => { setPassword(e.target.value); if (reset.isError) reset.reset(); }} aria-invalid={short || undefined} aria-describedby={messageId("rp-password", true)} />
        </Field>
        <Refusal refused={reset.isError ? problemKey(reset.error) : null} form={formRef}>{reset.isError ? t(problemKey(reset.error)) : null}</Refusal>
        <Buttons busy={reset.isPending} label={t("acc.reset.submit")} onCancel={onClose} />
      </form>
    </Modal>
  );
}

/** A lost phone: the person is signed out, and sets up their authenticator app again at the next sign-in. */
function ResetTwoFactor({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useTranslation();
  const reset = useResetTwoFactor(), formRef = useRef<HTMLFormElement>(null);
  const refused = reset.isError ? problemKey(reset.error) : null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    reset.mutate(a.uid, { onSuccess: () => { toast.success(t("acc.tfr.done", { name: a.name })); onClose(); } });
  };
  return (
    <Modal title={t("acc.tfr.button")} text={t("acc.tfr.text", { name: a.name })}>
      <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Refusal refused={refused} form={formRef}>{refused ? t(refused) : null}</Refusal>
        <Buttons busy={reset.isPending} label={t("acc.tfr.button")} onCancel={onClose} />
      </form>
    </Modal>
  );
}

type Open = { kind: "new" } | { kind: "edit" | "reset" | "twoFactor"; account: Account } | null;

export function AccountsPage() {
  const { t } = useTranslation(), { user } = useSession();
  const accounts = useAccounts(user.admin === true), mail = useMailStatus(user.admin === true);
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);

  if (!user.admin) return <PageLayout title={t("acc.pg.title")}><Card className="p-6"><EmptyState icon={ShieldCheck} title={t("acc.pg.onlyAdmin")} /></Card></PageLayout>;

  return (
    <PageLayout title={t("acc.pg.title")} text={t("acc.pg.text")}
      actions={<Button type="button" className={mainBtn} onClick={() => setOpen({ kind: "new" })}><UserPlus aria-hidden />{t("acc.pg.new")}</Button>}>
      {/* whether an address on an account does anything on this server */}
      {mail.data ? (
        <p data-mail={mail.data.on ? "on" : "off"} className="flex items-start gap-2 px-2 text-[0.8125rem] text-muted-foreground">
          {mail.data.on ? <Mail aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-text" /> : <MailX aria-hidden className="mt-0.5 size-4 shrink-0" />}
          <span>{mail.data.on ? <>{t("acc.mail.on")} <bdi dir="ltr" className="font-medium text-foreground">{mail.data.from}</bdi></> : t("acc.mail.off")}</span>
        </p>
      ) : null}
      <Card className="overflow-hidden">
        {accounts.isPending ? (
          <div aria-busy="true" className="flex flex-col gap-3 p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : accounts.isError ? (
          <div className="p-6"><EmptyState icon={TriangleAlert} title={t("acc.pg.loadErr")}><Button type="button" variant="outline" className={plainBtn} onClick={() => void accounts.refetch()}>{t("acc.in.retry")}</Button></EmptyState></div>
        ) : (
          // one line per account on a wide screen; on a tablet held upright two lines, so that no name, role or address is cut short
          <ul aria-label={t("acc.pg.title")} className="divide-y divide-line lg:grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            {accounts.data.map((a) => {
              const own = a.uid === user.uid;
              return (
                <li key={a.uid} data-account={a.username} className={cn("grid items-center gap-x-4 gap-y-2.5 px-4 py-3.5 md:grid-cols-[minmax(0,1fr)_auto] md:px-5 lg:col-span-4 lg:grid-cols-subgrid", !a.active && "bg-muted/40")}>
                  <div className="flex min-w-0 items-center gap-3">
                    <PersonAvatar initials={initialsOf(a.name)} className={a.active ? undefined : "opacity-50"} />
                    <div className="min-w-0 leading-tight">
                      <p className="truncate font-semibold"><bdi>{a.name}</bdi>{own ? <span className="font-normal text-muted-foreground"> · {t("acc.pg.you")}</span> : null}</p>
                      <p className="text-[0.8125rem] text-muted-foreground"><Code>{a.username}</Code></p>
                      {a.email ? (
                        // the whole address, on two lines where the column is narrow: half an address tells nothing
                        <p className="mt-0.5 flex min-w-0 flex-wrap items-start gap-x-1 text-[0.8125rem] text-muted-foreground">
                          {a.emailAlerts ? <Mail aria-hidden className="mt-0.5 size-3.5 shrink-0" /> : <BellOff aria-hidden className="mt-0.5 size-3.5 shrink-0" />}
                          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><bdi dir="ltr">{a.email}</bdi></span>
                          {a.emailAlerts ? null : <span className="basis-full">{t("acc.pg.noMail")}</span>}
                        </p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span>{t(roleKey(a.role))}</span>
                    {a.admin ? <span className={cn(pill, "bg-primary-soft text-primary-text")}><ShieldCheck aria-hidden className="size-3.5" />{t("acc.pg.admin")}</span> : null}
                    {a.twoFactor ? <span className={cn(pill, "bg-ok-soft text-ok")}><Smartphone aria-hidden className="size-3.5" />{t("acc.pg.twoFactor")}</span> : null}
                  </div>
                  <div className="min-w-0 text-[0.8125rem] leading-snug">
                    {a.active
                      ? <span className={cn(pill, a.mustChangePassword ? "bg-warn-soft text-warn" : "bg-ok-soft text-ok")}>{t(a.mustChangePassword ? "acc.pg.mustChange" : "acc.pg.active")}</span>
                      : <span className={cn(pill, "bg-muted text-muted-foreground")}>{t("acc.pg.off")}</span>}
                    <p className="mt-1 text-muted-foreground">{t("acc.pg.seen")} · <bdi className="num">{a.lastSeenAt ? formatStamp(a.lastSeenAt) : t("acc.pg.never")}</bdi></p>
                  </div>
                  <div className="flex flex-wrap gap-2 md:justify-end">
                    <Button type="button" variant="outline" className={smallBtn} aria-label={t("acc.pg.editOf", { name: a.name })} onClick={() => setOpen({ kind: "edit", account: a })}><Pencil aria-hidden />{t("acc.pg.edit")}</Button>
                    {/* one's own password is changed from the menu, with the current one */}
                    {own ? null : <Button type="button" variant="outline" className={smallBtn} aria-label={t("acc.pg.resetOf", { name: a.name })} onClick={() => setOpen({ kind: "reset", account: a })}><KeyRound aria-hidden />{t("acc.pg.reset")}</Button>}
                    {/* a lost phone is reset by another administrator; one's own app is managed from the menu */}
                    {own || !a.twoFactor ? null : <Button type="button" variant="outline" className={smallBtn} title={t("acc.tfr.button")} aria-label={`${t("acc.tfr.button")} · ${a.name}`} onClick={() => setOpen({ kind: "twoFactor", account: a })}><ShieldOff aria-hidden /><span className="sr-only">{t("acc.tfr.button")}</span></Button>}
                  </div>
                </li>
              );
            })}
            {accounts.data.length ? null : <li className="p-6 lg:col-span-4"><EmptyState icon={Users} title={t("acc.pg.title")} /></li>}
          </ul>
        )}
      </Card>
      <Dialog open={!!open} onOpenChange={(o) => { if (!o) close(); }}>
        {open?.kind === "new" ? <NewAccount onClose={close} /> : null}
        {open?.kind === "edit" ? <EditAccount account={open.account} own={open.account.uid === user.uid} mailOn={mail.data?.on === true} onClose={close} /> : null}
        {open?.kind === "reset" ? <ResetPassword account={open.account} onClose={close} /> : null}
        {open?.kind === "twoFactor" ? <ResetTwoFactor account={open.account} onClose={close} /> : null}
      </Dialog>
    </PageLayout>
  );
}
