/* Before anyone is in: signing in, and replacing a password that an administrator chose. Only with a server.
   These pages stand outside the session, so they get the language from their caller. */
import { WifiOff } from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSetMe, useSignIn, useSignInCode, useSignOut } from "@/api/auth";
import { Field, messageId } from "@/components/field";
import { Logo } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Person } from "@/domain/types";
import { LANGS, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";
import { Busy, cleanCode, CodeInput, FormProblem, mainBtn, PasswordForm, PasswordInput, plainBtn, problemKey, tall } from "./parts";
import { SetUpApp } from "./two-factor";
import "./strings";

interface FrameProps { lang: Lang; onLang: (lang: Lang) => void }

/** One white card in the middle of the page, the logo above it and the three languages under it. */
function Frame({ lang, onLang, title, text, children }: FrameProps & { title: string; text: ReactNode; children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <div className="h-full overflow-y-auto">
      <div className="grid min-h-full place-items-center px-4 py-8">
        <main className="flex w-full max-w-[25rem] flex-col gap-6">
          <Logo className="mx-auto w-[128px]" />
          <section className="animate-rise rounded-[22px] bg-card p-6 shadow-panel md:p-8">
            <h1 className="text-[1.375rem] leading-tight font-bold">{title}</h1>
            <p className="mt-1.5 mb-6 text-ink-2">{text}</p>
            {children}
          </section>
          <nav aria-label={t("acc.lang")} className="flex justify-center gap-1">
            {LANGS.map((l) => (
              <button key={l.id} type="button" lang={l.id} aria-current={l.id === lang ? "true" : undefined} onClick={() => onLang(l.id)}
                className={cn("h-9 rounded-full px-3.5 text-[0.8125rem] font-medium text-ink-2 outline-none hover:bg-card focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11", l.id === lang && "bg-card font-semibold text-primary-text shadow-panel")}>
                {l.label}
              </button>
            ))}
          </nav>
        </main>
      </div>
    </div>
  );
}

export function SignIn({ lang, onLang, unreachable, onRetry }: FrameProps & { /** the server did not answer when asked who this is */ unreachable?: boolean; onRetry?: () => void }) {
  const { t } = useTranslation();
  const signIn = useSignIn(), signInCode = useSignInCode(), signOut = useSignOut();
  const [form, setForm] = useState({ username: "", password: "" }), [tried, setTried] = useState(false);
  const missing = { username: tried && !form.username.trim(), password: tried && !form.password };
  // the second step: the password was right, the server waits for a code of the person's app (five minutes, three tries)
  const [code, setCode] = useState(""), [codeTried, setCodeTried] = useState(false), [again, setAgain] = useState<unknown>(null);
  const needCode = signIn.data?.needCode === true && !again;

  if (unreachable) return (
    <Frame lang={lang} onLang={onLang} title={t("acc.in.down")} text={t("acc.in.downText")}>
      <div className="flex flex-col items-center gap-5">
        <span className="grid size-14 place-items-center rounded-full bg-warn-soft text-warn"><WifiOff aria-hidden className="size-6" /></span>
        <Button type="button" onClick={onRetry} className={cn(mainBtn, "w-full")}>{t("acc.in.retry")}</Button>
      </div>
    </Frame>
  );

  if (needCode) {
    const typed = cleanCode(code), codeProblem = codeTried && !typed ? t("acc.err.codeNeeded") : signInCode.isError && problemKey(signInCode.error) === "acc.err.code" ? t("acc.err.code") : undefined;
    const sendCode = (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const el = e.currentTarget;
      setCodeTried(true);
      if (!typed) { el.querySelector<HTMLElement>("#in-code")?.focus(); return; }
      signInCode.mutate(typed, {
        onError: (error) => {
          // the ticket of the password step is gone (too late, or the tries are spent): back to the password, saying why
          if (problemKey(error) === "acc.err.codeExpired") { setAgain(error); setCode(""); setCodeTried(false); signInCode.reset(); signIn.reset(); }
          else el.querySelector<HTMLInputElement>("#in-code")?.select();
        },
      });
    };
    const back = () => { setAgain("back"); setCode(""); setCodeTried(false); signInCode.reset(); signIn.reset(); signOut.mutate(); };
    return (
      <Frame lang={lang} onLang={onLang} title={t("acc.code.title")} text={t("acc.code.text")}>
        <form onSubmit={sendCode} noValidate className="flex flex-col gap-4">
          <Field id="in-code" label={t("acc.code.label")} hint={t("acc.code.hint")} error={codeProblem}>
            <CodeInput id="in-code" name="code" autoFocus value={code} onChange={(e) => { setCode(e.target.value); if (signInCode.isError) signInCode.reset(); }} aria-invalid={!!codeProblem || undefined} aria-describedby={messageId("in-code", true)} />
          </Field>
          <FormProblem>{signInCode.isError && !codeProblem ? t(problemKey(signInCode.error)) : null}</FormProblem>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={signInCode.isPending} className={cn(mainBtn, "flex-1")}>{signInCode.isPending ? <Busy /> : null}{t("acc.code.submit")}</Button>
            <Button type="button" variant="outline" className={plainBtn} onClick={back}>{t("acc.code.back")}</Button>
          </div>
        </form>
      </Frame>
    );
  }

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    setTried(true);
    setAgain(null);
    const first = !form.username.trim() ? "username" : !form.password ? "password" : null;
    if (first) { el.querySelector<HTMLElement>(`#in-${first}`)?.focus(); return; }
    // a refusal leaves both fields as typed, with the caret where the mistake most often is
    signIn.mutate({ username: form.username.trim(), password: form.password, lang }, { onError: () => el.querySelector<HTMLInputElement>("#in-password")?.select() });
  };
  const set = (k: "username" | "password") => (e: { target: { value: string } }) => { setForm({ ...form, [k]: e.target.value }); if (signIn.isError) signIn.reset(); if (again) setAgain(null); };
  // after a code step that ran out: why the password is asked again
  const expired = again && again !== "back" ? t(problemKey(again)) : null;

  return (
    <Frame lang={lang} onLang={onLang} title={t("acc.in.title")} text={t("acc.in.text")}>
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field id="in-username" label={t("acc.in.username")} error={missing.username ? t("acc.err.username") : undefined}>
          <Input id="in-username" name="username" dir="auto" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus className={tall}
            value={form.username} onChange={set("username")} aria-invalid={missing.username || undefined} aria-describedby={messageId("in-username", missing.username)} />
        </Field>
        <Field id="in-password" label={t("acc.in.password")} error={missing.password ? t("acc.err.password") : undefined}>
          <PasswordInput id="in-password" name="password" autoComplete="current-password"
            value={form.password} onChange={set("password")} aria-invalid={missing.password || undefined} aria-describedby={messageId("in-password", missing.password)} />
        </Field>
        <FormProblem>{signIn.isError ? t(problemKey(signIn.error)) : expired}</FormProblem>
        <Button type="submit" disabled={signIn.isPending} className={cn(mainBtn, "mt-1 w-full")}>{signIn.isPending ? <Busy /> : null}{t("acc.in.submit")}</Button>
        <p className="text-center text-[0.8125rem] text-muted-foreground">{t("acc.in.forgot")}</p>
      </form>
    </Frame>
  );
}

/** An administrator (or everyone, by the server's rule) signs in with a code too: nothing opens until the app is set up. */
export function SetUpTwoFactor({ user, lang, onLang }: FrameProps & { user: Person }) {
  const { t } = useTranslation();
  const signOut = useSignOut(), setMe = useSetMe();
  return (
    <Frame lang={lang} onLang={onLang} title={t("acc.tf.title")} text={<><bdi className="font-medium text-foreground">{user.name}</bdi> · {t("acc.tf.must")}</>}>
      <SetUpApp user={user} replacing={false} onDone={(u) => { setMe(u); toast.success(t("acc.tf.onDone")); }}
        extra={<Button type="button" variant="outline" className={plainBtn} disabled={signOut.isPending} onClick={() => signOut.mutate(undefined, { onError: () => toast.error(t("acc.out.failed"), { id: "sign-out" }) })}>{t("acc.menu.out")}</Button>} />
    </Frame>
  );
}

/** The first sign-in with a password someone else knows: nothing opens until it is replaced. */
export function NewPassword({ user, lang, onLang }: FrameProps & { user: Person }) {
  const { t } = useTranslation();
  const signOut = useSignOut();
  return (
    <Frame lang={lang} onLang={onLang} title={t("acc.np.title")} text={<><bdi className="font-medium text-foreground">{user.name}</bdi> · {t("acc.np.text")}</>}>
      <PasswordForm id="np" currentLabel={t("acc.np.current")} submitLabel={t("acc.np.submit")} withCode={user.twoFactor === true}
        extra={<Button type="button" variant="outline" className={plainBtn} disabled={signOut.isPending} onClick={() => signOut.mutate(undefined, { onError: () => toast.error(t("acc.out.failed"), { id: "sign-out" }) })}>{t("acc.menu.out")}</Button>} />
    </Frame>
  );
}
