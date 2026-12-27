/* What is shown when a page cannot be loaded or breaks: the app's own words and a way on, never the library's error page. */
import { RotateCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useRouteError } from "react-router";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** A page that was not loaded yet when the site was updated, or when the network dropped: its file is not there any more. */
const notLoaded = (error: unknown) => error instanceof Error && /dynamically imported module|module script failed|failed to fetch|load failed|loading chunk/i.test(error.message);

/** `whole`: it stands for the whole window; otherwise it takes the place of one page, inside the menu. */
export function ErrorScreen({ whole = false }: { whole?: boolean }) {
  const { t } = useTranslation(), kind = notLoaded(useRouteError()) ? "load" : "page";
  return (
    <div role="alert" className={cn("flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center", whole ? "min-h-dvh" : "rounded-[18px] bg-card")}>
      <h1 className="text-lg font-semibold">{t(`err.${kind}.title`)}</h1>
      <p className="max-w-sm text-sm text-ink-2">{t(`err.${kind}.text`)}</p>
      {/* a full reload fetches the current version of the site; what was saved is kept */}
      <Button type="button" className="mt-1 rounded-full max-md:h-11" onClick={() => window.location.reload()}><RotateCw aria-hidden />{t("err.reload")}</Button>
    </div>
  );
}
