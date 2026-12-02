"use client";

import { ArrowLeft, ChevronDown, ChevronUp, Lock, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { use, useState, type ReactNode } from "react";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { EnumBadge } from "@/components/badges";
import { DeleteRecord } from "@/components/delete-record";
import { Person } from "@/components/person";
import { PhaseDialog, ProjectDialog } from "@/components/projects/project-dialogs";
import { StatusBadge } from "@/components/status-badge";
import { StatusPage } from "@/components/status-page";
import { TaskProgress, TaskStatusBadge } from "@/components/team/task-bits";
import { TaskDialog } from "@/components/team/task-dialog";
import { TaskSheet } from "@/components/team/task-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { ProjectDetail, ProjectPhase } from "@/lib/api-types";
import { isoDate } from "@/lib/dates";
import { formatWith } from "@/lib/format";
import { can } from "@/lib/permissions";
import { isProjectOverdue } from "@/lib/projects";
import { cn } from "@/lib/utils";

type Task = ProjectDetail["tasks"][number];
type Range = { from: number; days: number } | null;

const DAY_MS = 86_400_000;
const ms = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** The days the timeline spans: from the earliest date in the project to the latest, today included. */
function rangeOf(project: ProjectDetail, today: string): Range {
  const days = [
    project.startDate,
    project.dueDate,
    ...project.phases.flatMap((p) => [p.startDate, p.endDate]),
    ...project.tasks.flatMap((t) => [t.startDate, t.dueDate]),
  ].filter((d): d is string => !!d);
  if (days.length === 0) return null;
  const from = Math.min(...days.map(ms), ms(today));
  const to = Math.max(...days.map(ms), ms(today));
  return { from, days: Math.round((to - from) / DAY_MS) + 1 };
}

/** Where a span of days sits on the timeline, as percentages of its width. */
function place(range: Range, start: string | null, end: string | null) {
  if (!range || (!start && !end)) return null;
  const a = ms(start ?? end!);
  const b = ms(end ?? start!);
  const left = ((Math.min(a, b) - range.from) / DAY_MS / range.days) * 100;
  const width = ((Math.abs(b - a) / DAY_MS + 1) / range.days) * 100;
  return { left: `${left}%`, width: `${Math.max(width, 0.8)}%` };
}

/** The first of each month within the timeline, for its scale. */
function months(range: Range) {
  if (!range) return [];
  const out: { day: string; left: string }[] = [];
  const d = new Date(range.from);
  d.setUTCDate(1);
  for (;;) {
    d.setUTCMonth(d.getUTCMonth() + 1);
    const at = d.getTime();
    if (at >= range.from + range.days * DAY_MS) break;
    const share = ((at - range.from) / DAY_MS / range.days) * 100;
    // Too near the end for its label to fit.
    if (share > 92) break;
    out.push({ day: d.toISOString().slice(0, 10), left: `${share}%` });
  }
  return out;
}

/**
 * A project: its phases, in order, as bands on a timeline, each with its tasks as bars from their
 * start to their due date. The tasks are Team Management tasks: an Admin adds them to a phase and
 * opens any; a member opens their own. A confidential task is shown only to its member and the
 * Admins. Phases roll up their tasks' progress; the project is offered as completed when all are done.
 */
export default function ProjectPage({ params }: PageProps<"/[locale]/projects/[id]">) {
  const { id } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const format = useFormat();
  const me = useCurrentUser();
  const admin = can(me.role, "manager");
  const [editing, setEditing] = useState(false);
  const [phaseDialog, setPhaseDialog] = useState<ProjectPhase | "new" | null>(null);
  const [adding, setAdding] = useState<{ phaseId: number | null; startDate: string | null; dueDate: string | null } | null>(null);
  const [openTask, setOpenTask] = useState<number | null>(null);
  const { data: project, isLoading } = useApi<ProjectDetail>(`/projects/${id}`);
  const complete = useApiMutation(
    (p: ProjectDetail) =>
      api(`/projects/${p.id}`, { method: "PATCH", body: { name: p.name, description: p.description, ownerId: p.ownerId, status: "completed", startDate: p.startDate, dueDate: p.dueDate } }),
    { success: t("projects.saved") },
  );

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (!project) return <StatusPage kind="notFound" home="/projects" />;

  const today = isoDate();
  const range = rangeOf(project, today);
  const loose = project.tasks.filter((x) => x.phaseId === null);
  const allFinished = project.phases.length > 0 && project.phases.every((p) => p.taskCount > 0 && p.doneCount === p.taskCount) && loose.every((x) => x.status === "confirmed");
  const mayOpen = (task: Task) => admin || task.assigneeId === me.id;

  return (
    <div className="space-y-6">
      <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 rtl:rotate-180" />
        {t("projects.back")}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <EnumBadge kind="projectStatus" value={project.status} />
            {isProjectOverdue(project, today) && <StatusBadge tone="danger">{t("projects.overdue")}</StatusBadge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">{project.name}</h1>
          {project.description && <p className="max-w-2xl text-muted-foreground">{project.description}</p>}
        </div>
        {admin && (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>
              <Pencil />
              {t("common.edit")}
            </Button>
            <DeleteRecord impact={`project/${project.id}`} path={`/projects/${project.id}`} name={project.name} detail={t("projects.deleteDetail")} onDeleted={() => router.push("/projects")} />
          </div>
        )}
      </div>

      <Card>
        <CardContent className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={t("projects.owner")}>{project.ownerName ? <Person name={project.ownerName} userId={project.ownerId} /> : "—"}</Fact>
          <Fact label={t("projects.start")}>{project.startDate ? format.date(project.startDate) : "—"}</Fact>
          <Fact label={t("projects.due")}>{project.dueDate ? format.date(project.dueDate) : "—"}</Fact>
          <Fact label={t("projects.tasksDone", { done: format.number(project.doneCount), total: format.number(project.taskCount) })}>
            <TaskProgress value={project.progress} done={project.status === "completed"} />
          </Fact>
        </CardContent>
      </Card>

      {allFinished && project.status !== "completed" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/40 bg-success-soft/50 p-4 text-sm" role="status">
          <span className="font-medium">{t("projects.allDone")}</span>
          {admin && (
            <Button size="sm" onClick={() => complete.mutate(project)} disabled={complete.isPending}>
              {t("projects.markCompleted")}
            </Button>
          )}
        </div>
      )}

      <section aria-labelledby="timeline" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="timeline" className="text-lg font-semibold">
            {t("projects.timeline")}
          </h2>
          {admin && (
            <Button size="sm" variant="outline" onClick={() => setPhaseDialog("new")}>
              <Plus />
              {t("projects.addPhase")}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("projects.confidentialHidden")}</p>

        <div className="@container overflow-hidden rounded-xl border bg-card" data-timeline>
          <Scale range={range} today={today} />
          {project.phases.length === 0 && loose.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{t("projects.noPhases")}</p>}
          {project.phases.map((phase, i) => (
            <PhaseBlock
              key={phase.id}
              phase={phase}
              first={i === 0}
              last={i === project.phases.length - 1}
              tasks={project.tasks.filter((x) => x.phaseId === phase.id)}
              range={range}
              today={today}
              admin={admin}
              mayOpen={mayOpen}
              onOpen={setOpenTask}
              onAdd={() => setAdding({ phaseId: phase.id, startDate: phase.startDate, dueDate: phase.endDate })}
              onEdit={() => setPhaseDialog(phase)}
            />
          ))}
          {loose.length > 0 && (
            <PhaseBlock phase={null} tasks={loose} range={range} today={today} admin={admin} mayOpen={mayOpen} onOpen={setOpenTask} onAdd={() => setAdding({ phaseId: null, startDate: null, dueDate: null })} />
          )}
        </div>
      </section>

      {editing && <ProjectDialog project={project} onClose={() => setEditing(false)} />}
      {phaseDialog && <PhaseDialog projectId={project.id} phase={phaseDialog === "new" ? undefined : phaseDialog} onClose={() => setPhaseDialog(null)} />}
      {adding && <TaskDialog start={{ projectId: project.id, ...adding }} onClose={() => setAdding(null)} />}
      {openTask !== null && <TaskSheet id={openTask} manager={admin} onClose={() => setOpenTask(null)} />}
    </div>
  );
}

/** The two columns of every row: what it is, then its place on the timeline (wide screens only). */
const ROW = "grid gap-x-4 gap-y-1 px-4 @3xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]";

/** The months across the top, and today. */
function Scale({ range, today }: { range: Range; today: string }) {
  const t = useTranslations("projects");
  const locale = useLocale();
  if (!range) return null;
  const now = place(range, today, today)!;
  return (
    <div className={cn(ROW, "hidden border-b bg-muted/40 py-2 @3xl:grid")} aria-hidden>
      <span className="text-xs font-medium text-muted-foreground">{t("timeline")}</span>
      <div className="relative h-5 text-[0.7rem] text-muted-foreground">
        {months(range).map((m) => (
          <span key={m.day} className="absolute top-0 border-s ps-1 whitespace-nowrap" style={{ insetInlineStart: m.left }}>
            {formatWith(`${m.day}T00:00:00Z`, locale, { month: "short", year: "2-digit", timeZone: "UTC" })}
          </span>
        ))}
        <span className="absolute -top-0.5 rounded bg-danger px-1 font-semibold whitespace-nowrap text-white" style={{ insetInlineStart: now.left }}>
          {t("today")}
        </span>
      </div>
    </div>
  );
}

/** A thin line down a row at today's place. */
function TodayLine({ range, today }: { range: Range; today: string }) {
  const at = place(range, today, today);
  return at ? <span aria-hidden className="pointer-events-none absolute inset-y-0 w-px bg-danger/60" style={{ insetInlineStart: at.left }} /> : null;
}

function PhaseBlock({
  phase,
  tasks,
  range,
  today,
  admin,
  first,
  last,
  mayOpen,
  onOpen,
  onAdd,
  onEdit,
}: {
  phase: ProjectPhase | null;
  tasks: Task[];
  range: Range;
  today: string;
  admin: boolean;
  first?: boolean;
  last?: boolean;
  mayOpen: (task: Task) => boolean;
  onOpen: (id: number) => void;
  onAdd: () => void;
  onEdit?: () => void;
}) {
  const t = useTranslations();
  const format = useFormat();
  const [removing, setRemoving] = useState(false);
  const move = useApiMutation((direction: "up" | "down") => api(`/phases/${phase!.id}/move`, { body: { direction } }));
  const name = phase?.name ?? t("projects.noPhase");
  const band = phase && place(range, phase.startDate, phase.endDate);
  const finished = !!phase && phase.taskCount > 0 && phase.doneCount === phase.taskCount;
  const dates = phase?.startDate && phase.endDate ? `${format.date(phase.startDate)} – ${format.date(phase.endDate)}` : phase ? t("projects.noDates") : null;

  return (
    <section aria-label={name} className="border-b last:border-b-0" data-phase={phase?.id ?? "none"}>
      <div className={cn(ROW, "items-center bg-muted/30 py-2.5")}>
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              {name}
              {finished && <StatusBadge tone="success">{t("projects.finished")}</StatusBadge>}
            </h3>
            <p className="text-xs text-muted-foreground">
              {[dates, phase && t("projects.phaseProgress", { done: format.number(phase.doneCount), total: format.number(phase.taskCount) })].filter(Boolean).join(" · ")}
            </p>
          </div>
          {admin && (
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="icon-sm" onClick={onAdd} aria-label={t("projects.addTaskTo", { phase: name })} title={t("projects.addTaskTo", { phase: name })}>
                <Plus />
              </Button>
              {phase && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t("projects.phaseActions", { name })}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuLabel className="max-w-56 truncate">{name}</DropdownMenuLabel>
                    <DropdownMenuItem onSelect={onEdit}>
                      <Pencil />
                      {t("projects.editPhase")}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={first} onSelect={() => move.mutate("up")}>
                      <ChevronUp />
                      {t("projects.movePhaseUp", { name })}
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={last} onSelect={() => move.mutate("down")}>
                      <ChevronDown />
                      {t("projects.movePhaseDown", { name })}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(true)}>
                      <Trash2 />
                      {t("projects.deletePhase")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          )}
        </div>
        <div className="relative hidden h-7 @3xl:block" aria-hidden>
          {band && (
            <div className={cn("absolute inset-y-1 overflow-hidden rounded-md bg-primary/15", finished && "bg-success/20")} style={{ insetInlineStart: band.left, width: band.width }}>
              <div className={cn("h-full", finished ? "bg-success/40" : "bg-primary/35")} style={{ width: `${phase!.progress}%` }} />
            </div>
          )}
          <TodayLine range={range} today={today} />
        </div>
      </div>

      <ul>
        {tasks.map((task) => {
          const bar = place(range, task.startDate, task.dueDate);
          const late = task.status !== "confirmed" && !!task.dueDate && task.dueDate < today;
          return (
            <li key={task.id} className={cn(ROW, "items-center border-t py-2")} data-project-task={task.id}>
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 items-start gap-2">
                  {task.confidential && <Lock className="size-3.5 shrink-0 text-danger" aria-label={t("team.confidential")} />}
                  {mayOpen(task) ? (
                    <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 text-start text-sm font-medium break-words hover:text-primary">
                      {task.title}
                    </button>
                  ) : (
                    <span className="min-w-0 text-sm font-medium break-words">{task.title}</span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  {task.assigneeName ? <Person name={task.assigneeName} userId={task.assigneeId} /> : t("projects.unassigned")}
                  <TaskStatusBadge status={task.status} />
                  <span className="tabular-nums">{task.progress}%</span>
                  {(task.startDate || task.dueDate) && (
                    <span className={cn("@3xl:hidden", late && "font-medium text-danger")}>
                      {[task.startDate, task.dueDate]
                        .filter(Boolean)
                        .map((d) => format.date(d!))
                        .join(" – ")}
                    </span>
                  )}
                </div>
              </div>
              <div className="relative hidden h-6 @3xl:block">
                {bar && (
                  <span
                    className={cn(
                      "absolute inset-y-1 rounded-full",
                      task.status === "confirmed" ? "bg-violet-500/70" : late ? "bg-danger/70" : task.status === "todo" ? "bg-muted-foreground/30" : "bg-teal-600/70",
                    )}
                    style={{ insetInlineStart: bar.left, width: bar.width }}
                    title={[task.startDate, task.dueDate].filter(Boolean).map((d) => format.date(d!)).join(" – ")}
                  />
                )}
                <TodayLine range={range} today={today} />
              </div>
            </li>
          );
        })}
        {tasks.length === 0 && phase && <li className="border-t px-4 py-3 text-xs text-muted-foreground">{t("projects.taskCount", { count: 0 })}</li>}
      </ul>

      {phase && (
        <DeleteRecord
          open={removing}
          onOpenChange={setRemoving}
          path={`/phases/${phase.id}`}
          name={phase.name}
          detail={t("projects.deletePhaseDetail")}
          labels={{ action: t("projects.deletePhase"), confirm: t("projects.deletePhaseConfirm", { name: phase.name }), done: t("projects.phaseDeleted") }}
        />
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground">{label}</p>
      <div className="font-medium">{children}</div>
    </div>
  );
}
