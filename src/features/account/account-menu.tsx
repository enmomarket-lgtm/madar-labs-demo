/* The menu under the person's name, with a server: who is signed in, their password, and the way out. */
import { KeyRound, LogOut, Mail, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { useSetPrefs, useSignOut } from "@/api/auth";
import { useSession } from "@/app/session";
import { Code } from "@/components/lab";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { PasswordDialog } from "./password-dialog";
import { TwoFactorDialog } from "./two-factor";
import "./strings";

export function AccountMenu({ side = "top", align = "start", trigger, children }: { side?: "top" | "bottom"; align?: "start" | "end"; /** the button with the person's name */ trigger: ReactNode; /** more items, after the account's own */ children?: ReactNode }) {
  const { t } = useTranslation(), { user } = useSession(), navigate = useNavigate();
  const signOut = useSignOut(), prefs = useSetPrefs();
  const [password, setPassword] = useState(false), [twoFactor, setTwoFactor] = useState(false);
  const address = user.email;
  // the next person at this computer starts from the home page, not from this one's last record; the move comes after
  // the way out, or the home page would ask the server for lists it no longer gives. Not signed out: this person stays, and is told.
  const out = () => void signOut.mutateAsync().then(() => navigate("/"), () => toast.error(t("acc.out.failed"), { id: "sign-out" }));
  const setMail = (on: boolean) => prefs.mutate({ emailAlerts: on }, { onSuccess: () => toast.success(on ? t("acc.menu.mailOn", { to: address }) : t("acc.menu.mailOff"), { id: "mail-alerts" }) });
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
        <DropdownMenuContent side={side} align={align} className="max-h-[min(34rem,var(--radix-dropdown-menu-content-available-height))] min-w-60 overflow-y-auto">
          <DropdownMenuLabel className="leading-tight">
            <bdi className="block text-sm font-semibold text-foreground">{user.name}</bdi>
            <span className="font-normal">{t("role." + user.role)}{user.username ? <> · <Code>{user.username}</Code></> : null}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          {user.admin ? <DropdownMenuItem onSelect={() => void navigate("/accounts")}><Users aria-hidden />{t("acc.menu.accounts")}</DropdownMenuItem> : null}
          <DropdownMenuItem onSelect={() => setPassword(true)}><KeyRound aria-hidden />{t("acc.menu.password")}</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setTwoFactor(true)}><ShieldCheck aria-hidden />{t("acc.menu.twoFactor")}<span className="ms-auto text-xs text-muted-foreground">{t(user.twoFactor ? "acc.menu.on" : "acc.menu.off")}</span></DropdownMenuItem>
          {/* only someone whose account has an address: the lab manager gives it, the person decides whether to be written to */}
          {address ? <DropdownMenuCheckboxItem checked={user.emailAlerts !== false} disabled={prefs.isPending} onCheckedChange={(on) => setMail(on === true)}><Mail aria-hidden />{t("acc.menu.mail")}</DropdownMenuCheckboxItem> : null}
          <DropdownMenuItem onSelect={out}><LogOut aria-hidden />{t("acc.menu.out")}</DropdownMenuItem>
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
      <PasswordDialog open={password} onOpenChange={setPassword} />
      <TwoFactorDialog open={twoFactor} onOpenChange={setTwoFactor} />
    </>
  );
}
