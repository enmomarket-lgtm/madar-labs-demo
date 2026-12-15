/* Systems 2 and 3 as an early concept: development of existing products, and new products. A list of files and the open file. */
import { Info, Layers, Plus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { useCreateProject, useDevelopments, useProjects } from "@/api/hooks";
import { listCard, SplitLayout } from "@/app/app-shell";
import { useSession } from "@/app/session";
import { Code, EmptyState, FileStatus } from "@/components/lab";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useIsNarrow } from "@/lib/use-screen";
import { seesResults } from "@/domain/queues";
import type { Development, Project } from "@/domain/types";
import { formatDayMonth, normalize } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ExistingDetail } from "./existing-detail";
import { OpenFile } from "./open-file";
import { btn, Field, Modal } from "./parts";
import { ProjectDetail } from "./project-detail";
import "./strings";

type Kind = "existing" | "new";
const REQUEST_FIELDS = ["name", "requester", "brief"] as const;
const BLANK = { name: "", requester: "", brief: "" };

/** A request for a new product, entered by lab staff. It opens a project file. */
function NewRequest({ onOpened }: { onOpened: (id: string) => void }) {
  const { t } = useTranslation();
  const create = useCreateProject();
  const [open, setOpen] = useState(false), [form, setForm] = useState(BLANK), [tried, setTried] = useState(false);
  const missing = (k: (typeof REQUEST_FIELDS)[number]) => tried && !form[k].trim();
  const control = (k: (typeof REQUEST_FIELDS)[number]) => ({
    id: `rq-${k}`, name: k, dir: "auto", value: form[k], "aria-invalid": missing(k) || undefined, "aria-describedby": missing(k) ? `rq-${k}-err` : undefined,
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value }),
  });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setTried(true);
    const first = REQUEST_FIELDS.find((k) => !form[k].trim());
    if (first) { e.currentTarget.querySelector<HTMLElement>(`#rq-${first}`)?.focus(); return; }
    create.mutate(form, { onSuccess: (p) => { setOpen(false); onOpened(p.id); }, onError: () => toast.error(t("dvx.saveErr")) });
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) { setForm(BLANK); setTried(false); } }}>
      <DialogTrigger asChild><Button type="button" variant="outline" className={cn(btn.plain, "w-full")}><Plus aria-hidden />{t("dv.newRequest")}</Button></DialogTrigger>
      <Modal title={t("dv.reqTitle")} text={t("dv.reqSub")}>
        <form noValidate onSubmit={submit}>
          <div className="flex flex-col gap-3.5 px-5 pt-1.5 pb-4">
            <Field id="rq-name" label={t("dv.pName")} error={missing("name") ? t("dv.required") : undefined}><Input autoFocus autoComplete="off" className="h-9" {...control("name")} /></Field>
            <Field id="rq-requester" label={t("dv.pReq")} error={missing("requester") ? t("dv.required") : undefined}><Input autoComplete="off" className="h-9" {...control("requester")} /></Field>
            <Field id="rq-brief" label={t("dv.pBrief")} error={missing("brief") ? t("dv.required") : undefined}><Textarea rows={3} {...control("brief")} /></Field>
          </div>
          <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
            <DialogClose asChild><Button type="button" variant="outline" className={btn.plain}>{t("imp.cancel")}</Button></DialogClose>
            <Button type="submit" className={btn.primary} disabled={create.isPending}>{t("dv.open")}</Button>
          </div>
        </form>
      </Modal>
    </Dialog>
  );
}

function Files({ kind }: { kind: Kind }) {
  const { t } = useTranslation(), { user } = useSession(), { id } = useParams(), navigate = useNavigate();
  const developments = useDevelopments(), projects = useProjects();
  const [q, setQ] = useState("");
  const narrow = useIsNarrow();
  const loading = kind === "new" ? projects.isPending : developments.isPending;
  const files: (Development | Project)[] = (kind === "new" ? projects.data : developments.data) ?? [];
  const current = files.find((x) => x.id === id);

  const n = normalize(q.trim());
  const rows = files.filter((x) => !n || normalize(`${x.name} ${x.id}`).includes(n));
  const list = (
    <>
      <div className="flex flex-none flex-col gap-2.5 px-3.5 pt-4 pb-2 max-md:px-0.5 max-md:pt-1 max-md:pb-3">
        <span className="inline-flex items-center gap-1.5 self-start rounded-full border px-2 py-0.5 text-xs whitespace-nowrap text-muted-foreground"><Info aria-hidden className="size-3.5" />{t("dv.concept")}</span>
        {kind === "new" && seesResults(user.id) ? <NewRequest onOpened={(pid) => void navigate(`/new/${pid}`)} /> : null}
        {/* the lab manager or the deputy hand work out: they open a file and name the chemist in charge */}
        {kind === "existing" && (user.id === "mgr" || user.id === "dep") ? <OpenFile onOpened={(fid) => void navigate(`/existing/${fid}`)} /> : null}
        <Input type="search" dir="auto" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("dv.find")} aria-label={t("dv.find")} className="h-9 rounded-full border-control px-4 max-md:h-11 max-md:bg-card" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 max-md:px-0.5 max-md:pb-6">
        {loading ? <div role="status" aria-busy="true" className="flex flex-col gap-2 p-2"><Skeleton className="h-20 rounded-[14px]" /><Skeleton className="h-20 rounded-[14px]" /></div> : (
          <ul className="flex flex-col gap-1 max-md:gap-2.5">
            {rows.map((x) => {
              const selected = x.id === current?.id;
              return (
                <li key={x.id}>
                  <Link to={`/${kind}/${x.id}`} aria-current={selected ? "true" : undefined}
                    className={cn("relative grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1 rounded-[14px] px-4 py-3 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 max-md:py-3.5 max-md:hover:bg-card", listCard,
                      selected && "bg-primary-soft before:absolute before:inset-y-2.5 before:start-0 before:w-1 before:rounded before:bg-primary hover:bg-primary-soft")}>
                    <span className="line-clamp-2 text-[0.9375rem] leading-snug font-semibold"><bdi>{x.name}</bdi></span>
                    <span className="num text-xs text-muted-foreground">{formatDayMonth(x.createdAt)}</span>
                    <span className="col-span-2 text-[0.8125rem] text-muted-foreground"><Code>{x.id}</Code> · <bdi>{x.owner}</bdi>{"versions" in x ? <> · {t("dv.versionsN", { count: x.versions.length })}</> : null}</span>
                    <span className="col-span-2 mt-1"><FileStatus status={x.status} /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {!loading && !rows.length ? <p className="px-4 py-6 text-center text-muted-foreground">{t("q.empty.other")}</p> : null}
      </div>
    </>
  );
  return (
    <SplitLayout list={list} listLabel={t("mod." + kind)} open={!!id}>
      {/* nobody starts on an empty screen: the first file opens by itself, and so does a link to a file that is not there */}
      {!current ? (loading ? null : files.length && (!narrow || id) ? <Navigate to={narrow ? `/${kind}` : `/${kind}/${files[0].id}`} replace /> : <EmptyState icon={Layers} title={t("mod." + kind)} text={t("dv.concept")} />)
        : "versions" in current ? <ExistingDetail key={current.id + user.id} file={current} />
          : <ProjectDetail key={current.id + user.id} file={current} />}
    </SplitLayout>
  );
}

export function DevelopmentPage({ kind }: { kind: Kind }) {
  const { user } = useSession();
  // formulas and new-product files stay inside the lab: an old link or a typed address leads home
  if (!seesResults(user.id)) return <Navigate to="/" replace />;
  // the two systems share this page; each keeps its own search
  return <Files key={kind} kind={kind} />;
}
