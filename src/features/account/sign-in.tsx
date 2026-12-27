/* The page before the app, where there are accounts. The browser-only demo never shows it: its people have no password. */
import { RotateCw } from "lucide-react";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSignIn } from "@/api/auth";
import { codeOf } from "@/api/errors";
import { Field, messageId, NativeSelect } from "@/components/field";
import { Logo } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LANGS, type Lang } from "@/i18n";
import "./strings";

/** Why the server said no, in the words of this page. It never says which of the two was wrong. */
function problemKey(error: unknown): string {
  const code = codeOf(error);
  return code === "unauthorized" || code === "invalid" || code === "forbidden" ? "acc.err.wrong" : code === "too_many" ? "acc.err.tooMany" : code === "network" || code === "server" ? "acc.err.network" : "acc.err.other";
}

interface Props {
  lang: Lang;
  onLang: (lang: Lang) => void;
  /** The question "who is signed in?" got no answer at all. */
  unreachable?: boolean;
  /** It is being asked again. */
  retrying?: boolean;
  /** How many times it got no answer. */
  tries?: number;
  onRetry?: () => void;
}

export function SignIn({ lang, onLang, unreachable, retrying, tries, onRetry }: Props) {
  const { t } = useTranslation(), signIn = useSignIn();
  const [form, setForm] = useState({ username: "", password: "" }), [tried, setTried] = useState(false);
  const missing = { username: tried && !form.username.trim(), password: tried && !form.password };
  const set = (k: "username" | "password") => (e: ChangeEvent<HTMLInputElement>) => { setForm({ ...form, [k]: e.target.value }); if (signIn.isError) signIn.reset(); };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    const first = !form.username.trim() ? "username" : !form.password ? "password" : null;
    if (first) { document.getElementById(`in-${first}`)?.focus(); return; }
    // a refusal leaves both fields as typed, with the caret where the mistake most often is
    const from = document.activeElement;
    signIn.mutate({ username: form.username.trim(), password: form.password }, { onError: () => {
      const field = document.getElementById("in-password") as HTMLInputElement | null, now = document.activeElement;
      // gone somewhere else while the answer was on its way (back to the name): the keyboard stays there
      if (now && now !== from && now !== document.body && now.isConnected) return;
      field?.focus(); field?.select();
    } });
  };
  // the refusal is about both fields, so it is read out with either
  const told = (id: string, wrong: boolean) => [messageId(id, wrong), signIn.isError ? "in-refused" : undefined].filter(Boolean).join(" ") || undefined;
  return (
    <main className="grid min-h-dvh place-items-center bg-background p-4">
      <div className="flex w-full max-w-sm flex-col gap-5 rounded-[18px] bg-card p-6 shadow-panel">
        <Logo className="w-[96px]" />
        {unreachable ? (
          <div className="flex flex-col gap-3">
            {/* put on the page anew after each try that failed, so it is read out anew; the button is not part of it and keeps the keyboard */}
            <div key={tries} role="alert" className="flex flex-col gap-3">
              <h1 className="text-lg font-semibold">{t("acc.in.down")}</h1>
              <p className="text-sm text-ink-2">{t("acc.in.downText")}</p>
            </div>
            {/* not switched off while it asks: the keyboard would lose its place */}
            <Button type="button" className="h-11 rounded-full aria-disabled:opacity-60" aria-disabled={retrying || undefined} onClick={retrying ? undefined : onRetry}><RotateCw aria-hidden className={retrying ? "animate-spin motion-reduce:animate-none" : undefined} />{t("acc.in.retry")}</Button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <div>
              <h1 className="text-lg font-semibold">{t("acc.in.title")}</h1>
              <p className="text-sm text-ink-2">{t("acc.in.text")}</p>
            </div>
            <Field id="in-username" label={t("acc.in.username")} error={missing.username ? t("acc.err.username") : undefined}>
              <Input id="in-username" name="username" dir="auto" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} autoFocus className="h-11"
                value={form.username} onChange={set("username")} aria-invalid={missing.username || undefined} aria-describedby={told("in-username", missing.username)} />
            </Field>
            <Field id="in-password" label={t("acc.in.password")} error={missing.password ? t("acc.err.password") : undefined}>
              <Input id="in-password" name="password" type="password" dir="ltr" autoComplete="current-password" className="h-11"
                value={form.password} onChange={set("password")} aria-invalid={missing.password || undefined} aria-describedby={told("in-password", missing.password)} />
            </Field>
            {signIn.isError ? <p id="in-refused" role="alert" className="text-[0.8125rem] font-medium text-bad">{t(problemKey(signIn.error))}</p> : null}
            <Button type="submit" disabled={signIn.isPending} className="mt-1 h-11 rounded-full">{t("acc.in.submit")}</Button>
          </form>
        )}
        <Field id="in-lang" label={t("acc.lang")}>
          <NativeSelect id="in-lang" value={lang} onChange={(e) => onLang(e.target.value as Lang)}>
            {LANGS.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.label}</option>)}
          </NativeSelect>
        </Field>
      </div>
    </main>
  );
}
