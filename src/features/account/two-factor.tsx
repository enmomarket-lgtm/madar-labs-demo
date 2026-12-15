/* Two-step sign-in: setting up an authenticator app, keeping its recovery codes, replacing the phone, switching it off.
   Only with a server. The same set-up serves the page an administrator cannot pass without it, and the menu's dialog. */
import { Check, Copy, Download, ExternalLink, KeyRound, RefreshCw, ShieldCheck, ShieldOff, Smartphone } from "lucide-react";
import { useMemo, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { encode } from "uqr";
import { useConfirmIdentity, useNewRecoveryCodes, useSetMe, useTwoFactorConfirm, useTwoFactorOff, useTwoFactorStart, type Proof } from "@/api/auth";
import { useSession } from "@/app/session";
import { Field } from "@/components/field";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import type { Person } from "@/domain/types";
import { cn } from "@/lib/utils";
import { Busy, cleanCode, CodeInput, FormProblem, mainBtn, Modal, PasswordInput, plainBtn, problemKey } from "./parts";
import "./strings";

/** The password, and a code of the app when it is on: what the server asks before anything about the second step changes. */
export function ProveForm({ id, withCode, submitLabel, busy, error, onProve, extra }: {
  id: string; withCode: boolean; submitLabel: string; busy: boolean; error: unknown; onProve: (proof: Proof) => void; /** a second button */ extra?: ReactNode;
}) {
  const { t } = useTranslation();
  const [password, setPassword] = useState(""), [code, setCode] = useState(""), [tried, setTried] = useState(false);
  const refused = error ? problemKey(error) : null;
  const problems = {
    password: tried && !password ? t("acc.err.password") : refused === "acc.err.current" ? t(refused) : undefined,
    code: withCode && tried && !cleanCode(code) ? t("acc.err.codeNeeded") : refused === "acc.err.code" ? t(refused) : undefined,
  };
  const general = refused && !problems.password && !problems.code ? t(refused) : null;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    setTried(true);
    const first = !password ? "password" : withCode && !cleanCode(code) ? "code" : null;
    if (first) { el.querySelector<HTMLElement>(`#${id}-${first}`)?.focus(); return; }
    onProve({ password, ...(withCode ? { code: cleanCode(code) } : {}) });
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field id={`${id}-password`} label={t("acc.tf.password")} error={problems.password}>
        <PasswordInput id={`${id}-password`} name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!problems.password || undefined} />
      </Field>
      {withCode ? (
        <Field id={`${id}-code`} label={t("acc.code.label")} hint={t("acc.code.hint")} error={problems.code}>
          <CodeInput id={`${id}-code`} name="code" value={code} onChange={(e) => setCode(e.target.value)} aria-invalid={!!problems.code || undefined} />
        </Field>
      ) : null}
      <FormProblem>{general}</FormProblem>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={busy} className={cn(mainBtn, "flex-1")}>{busy ? <Busy /> : null}{submitLabel}</Button>
        {extra}
      </div>
    </form>
  );
}

/**
 * Inside a form the server refused with "confirm_needed": the administrator gives their password (and code) again, then
 * the form is sent again by itself. A group of fields, not a form of its own: forms cannot be nested.
 */
export function ConfirmIdentity({ onConfirmed }: { onConfirmed: () => void }) {
  const { t } = useTranslation(), { user } = useSession();
  const confirm = useConfirmIdentity(), withCode = user.twoFactor === true;
  const [password, setPassword] = useState(""), [code, setCode] = useState(""), [tried, setTried] = useState(false);
  const refused = confirm.isError ? problemKey(confirm.error) : null;
  const problems = {
    password: tried && !password ? t("acc.err.password") : refused === "acc.err.current" ? t(refused) : undefined,
    code: withCode && tried && !cleanCode(code) ? t("acc.err.codeNeeded") : refused === "acc.err.code" ? t(refused) : undefined,
  };
  const go = () => {
    setTried(true);
    if (!password || (withCode && !cleanCode(code))) return;
    confirm.mutate({ password, ...(withCode ? { code: cleanCode(code) } : {}) }, { onSuccess: onConfirmed });
  };
  // Enter confirms here, instead of sending the form around these fields
  const enter = (e: KeyboardEvent) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  return (
    <div role="group" aria-labelledby="cf-title" className="flex flex-col gap-3 rounded-2xl border border-line bg-warn-soft/60 p-4">
      <div><p id="cf-title" className="font-semibold">{t("acc.cf.title")}</p><p className="text-[0.8125rem] text-ink-2">{t("acc.cf.text")}</p></div>
      <Field id="cf-password" label={t("acc.tf.password")} error={problems.password}>
        <PasswordInput id="cf-password" name="confirm-password" autoComplete="current-password" autoFocus value={password} onKeyDown={enter}
          onChange={(e) => { setPassword(e.target.value); if (confirm.isError) confirm.reset(); }} aria-invalid={!!problems.password || undefined} />
      </Field>
      {withCode ? (
        <Field id="cf-code" label={t("acc.code.label")} error={problems.code}>
          <CodeInput id="cf-code" name="confirm-code" value={code} onKeyDown={enter} onChange={(e) => { setCode(e.target.value); if (confirm.isError) confirm.reset(); }} aria-invalid={!!problems.code || undefined} />
        </Field>
      ) : null}
      <FormProblem>{refused && !problems.password && !problems.code ? t(refused) : null}</FormProblem>
      <Button type="button" onClick={go} disabled={confirm.isPending} className={cn(mainBtn, "w-full")}>{confirm.isPending ? <Busy /> : null}{t("acc.cf.submit")}</Button>
    </div>
  );
}

/** Copies a text, and says so on the button for a moment. */
function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  const copy = () => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 2000); }, () => toast.error(t("acc.tf.copyFailed")));
  return <Button type="button" variant="outline" className={cn(plainBtn, "h-9 max-md:h-11")} onClick={() => void copy()}>{done ? <Check aria-hidden /> : <Copy aria-hidden />}{done ? t("acc.tf.copied") : label}</Button>;
}

/** The ten recovery codes, shown once: copied, saved as a file, or written down, before the person goes on. */
export function RecoveryCodes({ codes, username, onKept }: { codes: string[]; username: string; onKept: () => void }) {
  const { t } = useTranslation();
  const text = codes.join("\n");
  const save = () => {
    const url = URL.createObjectURL(new Blob([`Madar Labs · ${username}\n${t("acc.tf.codesFile")}\n\n${text}\n`], { type: "text/plain" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `madar-labs-${username}-recovery.txt` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div className="flex flex-col gap-4">
      <div role="status" className="rounded-2xl bg-ok-soft px-4 py-3 text-[0.8125rem] font-medium text-ok"><ShieldCheck aria-hidden className="me-1 inline size-4 align-[-3px]" />{t("acc.tf.codesTitle")}</div>
      <p className="text-[0.875rem] text-ink-2">{t("acc.tf.codesText")}</p>
      <ol aria-label={t("acc.tf.codesTitle")} dir="ltr" className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-2xl border border-line bg-card px-4 py-3 font-mono text-[0.9375rem] select-all">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={text} label={t("acc.tf.copyCodes")} />
        <Button type="button" variant="outline" className={cn(plainBtn, "h-9 max-md:h-11")} onClick={save}><Download aria-hidden />{t("acc.tf.saveCodes")}</Button>
      </div>
      <Button type="button" className={cn(mainBtn, "w-full")} onClick={onKept}>{t("acc.tf.kept")}</Button>
    </div>
  );
}

/**
 * Setting up the app, from the password to the recovery codes. `replacing`: the app is on, and a new phone takes its place
 * (the old one's code is asked too). `onDone` receives the person as the server now sees them, once the codes are kept.
 */
/**
 * The app's address (key included) as a QR code, drawn on this page: the key is never sent anywhere to have a picture
 * made of it. Black on white whatever the theme, with the quiet margin of four squares the standard asks, so any phone
 * camera reads it.
 */
function QrCode({ text, label }: { text: string; label: string }) {
  const { size, path } = useMemo(() => {
    const { data, size } = encode(text, { ecc: "M", border: 4 });
    let path = "";
    data.forEach((row, y) => row.forEach((dark, x) => { if (dark) path += `M${x} ${y}h1v1h-1z`; }));
    return { size, path };
  }, [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="size-52 self-center rounded-xl border border-line" data-qr>
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function SetUpApp({ user, replacing, onDone, extra }: { user: Person; replacing: boolean; onDone: (user: Person) => void; extra?: ReactNode }) {
  const { t } = useTranslation();
  const start = useTwoFactorStart(), confirm = useTwoFactorConfirm();
  const [code, setCode] = useState(""), [tried, setTried] = useState(false);
  if (confirm.data) return <RecoveryCodes codes={confirm.data.recovery} username={user.username ?? ""} onKept={() => onDone(confirm.data.user)} />;
  if (!start.data) return <ProveForm id="tf-start" withCode={replacing} submitLabel={t("acc.tf.go")} busy={start.isPending} error={start.error} onProve={(p) => start.mutate(p)} extra={extra} />;

  const refused = confirm.isError ? problemKey(confirm.error) : null;
  const problem = tried && !/^\d{6}$/.test(cleanCode(code)) ? t("acc.err.codeNeeded") : refused ? t(refused) : undefined;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    if (!/^\d{6}$/.test(cleanCode(code))) { e.currentTarget.querySelector<HTMLElement>("#tf-code")?.focus(); return; }
    const field = e.currentTarget.querySelector<HTMLInputElement>("#tf-code");
    confirm.mutate(cleanCode(code), { onError: () => field?.select() });
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p className="text-[0.875rem] text-ink-2">{t("acc.tf.apps")}</p>
      <div className="flex flex-col gap-2">
        <p className="text-[0.875rem] font-medium">{t("acc.tf.step1")}</p>
        <QrCode text={start.data.uri} label={t("acc.tf.qr")} />
        <p className="text-[0.8125rem] text-ink-2">{t("acc.tf.orKey")}</p>
        <p dir="ltr" className="rounded-2xl border border-line bg-card px-4 py-3 text-center font-mono text-[1rem] font-semibold tracking-wide break-all select-all" data-key>{start.data.key}</p>
        <div className="flex flex-wrap gap-2">
          <CopyButton text={start.data.key.replace(/\s/g, "")} label={t("acc.tf.copy")} />
          {/* on the phone itself, the address opens the authenticator app with the key already in it */}
          <Button asChild variant="outline" className={cn(plainBtn, "h-9 max-md:h-11")}><a href={start.data.uri}><Smartphone aria-hidden />{t("acc.tf.open")}<ExternalLink aria-hidden className="size-3.5" /></a></Button>
        </div>
      </div>
      <Field id="tf-code" label={t("acc.tf.step2")} error={problem}>
        <CodeInput id="tf-code" name="code" inputMode="numeric" maxLength={7} value={code} onChange={(e) => { setCode(e.target.value); if (confirm.isError) confirm.reset(); }} aria-invalid={!!problem || undefined} />
      </Field>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={confirm.isPending} className={cn(mainBtn, "flex-1")}>{confirm.isPending ? <Busy /> : null}{t("acc.tf.confirm")}</Button>
        {extra}
      </div>
    </form>
  );
}

type Step = "menu" | "setup" | "codes" | "off";

/** From the menu under the person's name: whether the second step is on, and what can be done about it. */
export function TwoFactorDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useTranslation(), { user } = useSession(), setMe = useSetMe();
  const [step, setStep] = useState<Step>("menu");
  const codes = useNewRecoveryCodes(), off = useTwoFactorOff();
  const on = user.twoFactor === true, required = user.twoFactorRequired === true;
  const close = (o: boolean) => { onOpenChange(o); if (!o) { setStep("menu"); codes.reset(); off.reset(); } };
  const back = <Button type="button" variant="outline" className={plainBtn} onClick={() => { setStep("menu"); codes.reset(); off.reset(); }}>{t("acc.code.back")}</Button>;
  const action = "h-auto justify-start gap-3 rounded-2xl border-control bg-card px-4 py-3 text-start whitespace-normal";

  let body: ReactNode;
  if (step === "setup") body = <SetUpApp user={user} replacing={on} extra={back} onDone={(u) => { setMe(u); close(false); toast.success(t("acc.tf.onDone")); }} />;
  else if (step === "codes") body = codes.data
    ? <RecoveryCodes codes={codes.data.recovery} username={user.username ?? ""} onKept={() => close(false)} />
    : <ProveForm id="tf-codes" withCode submitLabel={t("acc.tf.newCodes")} busy={codes.isPending} error={codes.error} onProve={(p) => codes.mutate(p)} extra={back} />;
  else if (step === "off") body = <ProveForm id="tf-off" withCode submitLabel={t("acc.tf.switchOff")} busy={off.isPending} error={off.error} extra={back}
    onProve={(p) => off.mutate(p, { onSuccess: () => { close(false); toast.success(t("acc.tf.offDone")); } })} />;
  else body = (
    <div className="flex flex-col gap-3">
      <p role="status" className={cn("rounded-2xl px-4 py-3 text-[0.875rem] font-medium", on ? "bg-ok-soft text-ok" : "bg-warn-soft text-warn")}>
        {on ? <ShieldCheck aria-hidden className="me-1 inline size-4 align-[-3px]" /> : <ShieldOff aria-hidden className="me-1 inline size-4 align-[-3px]" />}
        {t(on ? "acc.tf.on" : "acc.tf.off")}{on && required ? <span className="block font-normal">{t("acc.tf.required")}</span> : null}
      </p>
      {on ? (
        <>
          <Button type="button" variant="outline" className={action} onClick={() => setStep("setup")}><Smartphone aria-hidden className="size-5" /><span>{t("acc.tf.replace")}</span></Button>
          <Button type="button" variant="outline" className={action} onClick={() => setStep("codes")}><RefreshCw aria-hidden className="size-5" /><span>{t("acc.tf.newCodes")}</span></Button>
          {required ? null : <Button type="button" variant="outline" className={cn(action, "text-bad")} onClick={() => setStep("off")}><ShieldOff aria-hidden className="size-5" /><span>{t("acc.tf.switchOff")}</span></Button>}
        </>
      ) : <Button type="button" className={cn(mainBtn, "w-full")} onClick={() => setStep("setup")}><KeyRound aria-hidden />{t("acc.tf.start")}</Button>}
    </div>
  );
  return (
    <Dialog open={open} onOpenChange={close}>
      <Modal title={t("acc.tf.title")} text={t("acc.tf.text")}>{body}</Modal>
    </Dialog>
  );
}
