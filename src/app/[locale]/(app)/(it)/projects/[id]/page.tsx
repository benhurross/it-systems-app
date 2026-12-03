"use client";

import { ArrowLeft, CalendarRange, ChevronRight, ClipboardCheck, FileText, Kanban, ListChecks, MessageSquare, MoreHorizontal, Pencil, Plus, Printer, ShieldAlert, Target, Users } from "lucide-react";
import { useTranslations } from "next-intl";
import { use, useEffect, useState, type ComponentType, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { EnumBadge } from "@/components/badges";
import { DeleteRecord } from "@/components/delete-record";
import { PersonAvatar } from "@/components/person";
import { PhaseDialog, ProjectDialog } from "@/components/projects/project-dialogs";
import {
  DeliverablesSection,
  EvaluationSection,
  HEALTH_TONE,
  ItemDialog,
  RECOMMENDATION_TONE,
  PeopleSection,
  ProjectBoard,
  PurposeSection,
  RecommendationDialog,
  RisksSection,
  ScopeSection,
  SectionPanel,
  UpdatesSection,
  useItemDialog,
} from "@/components/projects/project-sections";
import { ProjectTimeline, type ProjectTask } from "@/components/projects/project-timeline";
import { StatusBadge } from "@/components/status-badge";
import { StatusPage } from "@/components/status-page";
import { TaskProgress } from "@/components/team/task-bits";
import { TaskDialog } from "@/components/team/task-dialog";
import { TaskSheet } from "@/components/team/task-sheet";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { ProjectDetail, ProjectPhase } from "@/lib/api-types";
import { isoDate } from "@/lib/dates";
import { isProjectOverdue } from "@/lib/projects";
import { cn } from "@/lib/utils";

const DAY_MS = 86_400_000;

/** The project's sections, each opened from its tile into a panel from the side. */
type PanelName = "purpose" | "scope" | "evaluation" | "deliverables" | "risks" | "people" | "updates";

/**
 * A project, kept to one screen: who owns it, its dates, progress and budget at the top; a tile for
 * each of its sections (purpose, scope, the evaluation or deliverables, risks, people) that opens
 * the section in a panel from the side; the latest update; and its tasks as a board or on a
 * timeline of phases. An Admin or its owner changes it; only an Admin gives its tasks or deletes
 * it. It prints as a full report, every section included.
 */
export default function ProjectPage({ params }: PageProps<"/[locale]/projects/[id]">) {
  const { id } = use(params);
  const t = useTranslations();
  const router = useRouter();
  const format = useFormat();
  const me = useCurrentUser();
  const [view, setView] = useState<"board" | "timeline">("board");
  const [editing, setEditing] = useState(false);
  const [deciding, setDeciding] = useState(false);
  const [phaseDialog, setPhaseDialog] = useState<ProjectPhase | "new" | null>(null);
  const [adding, setAdding] = useState<{ phaseId: number | null; startDate: string | null; dueDate: string | null } | null>(null);
  const [openTask, setOpenTask] = useState<number | null>(null);
  const [panel, setPanel] = useState<PanelName | null>(null);
  const printing = usePrinting();
  const items = useItemDialog();
  const { data: project, isLoading } = useApi<ProjectDetail>(`/projects/${id}`);
  const complete = useApiMutation((p: ProjectDetail) => api(`/projects/${p.id}`, { method: "PATCH", body: { ...editable(p), status: "completed" } }), { success: t("projects.saved") });

  if (isLoading) return <Skeleton className="h-96 w-full" />;
  if (!project) return <StatusPage kind="notFound" home="/projects" />;

  const today = isoDate();
  const overdue = isProjectOverdue(project, today);
  const daysLeft = project.dueDate ? Math.round((Date.parse(`${project.dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS) : null;
  const allFinished =
    project.phases.length > 0 &&
    project.phases.every((p) => p.taskCount > 0 && p.doneCount === p.taskCount) &&
    project.tasks.filter((x) => x.phaseId === null).every((x) => x.status === "confirmed");
  const mayOpen = (task: ProjectTask) => project.mayPlan || task.assigneeId === me.id;
  const firstPhase = project.phases[0];

  return (
    <div className="space-y-6 print:space-y-4" data-project-page>
      <Link href="/projects" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="size-4 rtl:rotate-180" />
        {t("projects.back")}
      </Link>

      <Card className="gap-0 py-5" data-summary>
        <CardContent className="space-y-5">
          <header className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <EnumBadge kind="projectStatus" value={project.status} />
                <StatusBadge tone={HEALTH_TONE[project.health]}>{t(`projects.health.${project.health}`)}</StatusBadge>
                {overdue && <StatusBadge tone="danger">{t("projects.overdue")}</StatusBadge>}
                <span className="text-sm text-muted-foreground">
                  {t(`projects.types.${project.type}`)} · {t("projects.priorityIs", { priority: t(`projects.priorities.${project.priority}`) })}
                </span>
              </div>
              <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{project.name}</h1>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              {project.mayEdit && (
                <Button variant="outline" onClick={() => setEditing(true)}>
                  <Pencil />
                  {t("common.edit")}
                </Button>
              )}
              {project.mayPlan && (
                <DeleteRecord impact={`project/${project.id}`} path={`/projects/${project.id}`} name={project.name} detail={t("projects.deleteDetail")} onDeleted={() => router.push("/projects")} />
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" aria-label={t("projects.more")}>
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onSelect={() => window.print()}>
                    <Printer />
                    {t("projects.print")}
                  </DropdownMenuItem>
                  {project.mayEdit && project.status !== "completed" && (
                    <DropdownMenuItem onSelect={() => complete.mutate(project)}>{t("projects.markCompleted")}</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-t pt-4 text-sm lg:grid-cols-4">
            <Fact label={t("projects.owner")}>
              {project.ownerName ? (
                <span className="flex items-center gap-2">
                  <PersonAvatar name={project.ownerName} userId={project.ownerId} size="md" />
                  <span className="min-w-0 break-words">{project.ownerName}</span>
                </span>
              ) : (
                "—"
              )}
            </Fact>
            <Fact label={t("projects.dates")}>
              <span className="tabular-nums">
                {project.startDate ? format.date(project.startDate) : "—"} → {project.dueDate ? format.date(project.dueDate) : "—"}
              </span>
              {daysLeft !== null && project.status !== "completed" && (
                <span className={cn("block text-xs font-normal", daysLeft < 0 ? "text-danger" : "text-muted-foreground")}>
                  {daysLeft >= 0 ? t("projects.daysLeft", { count: daysLeft }) : t("projects.daysLate", { count: -daysLeft })}
                </span>
              )}
            </Fact>
            <Fact label={t("projects.tasksDone", { done: format.number(project.doneCount), total: format.number(project.taskCount) })}>
              <TaskProgress value={project.progress} done={project.status === "completed"} />
            </Fact>
            <Fact label={t("projects.budget")}>
              {project.budgetPlanned === null && project.budgetSpent === null ? (
                "—"
              ) : (
                <span className={project.budgetPlanned !== null && (project.budgetSpent ?? 0) > project.budgetPlanned ? "text-danger" : undefined}>
                  {t("projects.budgetOf", { spent: format.currency(project.budgetSpent ?? 0), planned: project.budgetPlanned === null ? "—" : format.currency(project.budgetPlanned) })}
                </span>
              )}
            </Fact>
          </dl>
        </CardContent>
      </Card>

      {allFinished && project.status !== "completed" && project.mayEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/40 bg-success-soft/50 p-4 text-sm print:hidden" role="status">
          <span className="font-medium">{t("projects.allDone")}</span>
          <Button size="sm" onClick={() => complete.mutate(project)} disabled={complete.isPending}>
            {t("projects.markCompleted")}
          </Button>
        </div>
      )}

      <SummaryTiles project={project} onOpen={setPanel} />
      <LatestUpdate project={project} onOpen={() => setPanel("updates")} />

      {printing && (
        <div className="hidden space-y-6 print:block" data-project-print>
          <PurposeSection project={project} onAddLink={() => undefined} onEditLink={() => undefined} />
          <ScopeSection project={project} />
          {project.type === "evaluation" ? (
            <EvaluationSection project={project} onAdd={() => undefined} onEdit={() => undefined} onDecide={() => undefined} />
          ) : (
            <DeliverablesSection project={project} onAdd={() => undefined} onEdit={() => undefined} />
          )}
        </div>
      )}

      <section aria-labelledby="project-tasks" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="project-tasks" className="text-xl font-semibold">
            {t("projects.projectTasks")}
          </h2>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <ToggleGroup type="single" variant="outline" value={view} onValueChange={(v) => v && setView(v as typeof view)} aria-label={t("projects.views.label")}>
              <ToggleGroupItem value="board" className="px-3">
                <Kanban />
                {t("projects.views.board")}
              </ToggleGroupItem>
              <ToggleGroupItem value="timeline" className="px-3">
                <CalendarRange />
                {t("projects.views.timeline")}
              </ToggleGroupItem>
            </ToggleGroup>
            {project.mayPlan && view === "timeline" && (
              <Button variant="outline" onClick={() => setPhaseDialog("new")}>
                <Plus />
                {t("projects.addPhase")}
              </Button>
            )}
            {project.mayPlan && (
              <Button onClick={() => setAdding({ phaseId: firstPhase?.id ?? null, startDate: firstPhase?.startDate ?? null, dueDate: firstPhase?.endDate ?? null })}>
                <Plus />
                {t("projects.addTask")}
              </Button>
            )}
          </div>
        </div>
        <p className="text-xs text-muted-foreground print:hidden">{t("projects.confidentialHidden")}</p>
        {view === "board" ? (
          <ProjectBoard tasks={project.tasks} today={today} mayOpen={mayOpen} onOpen={setOpenTask} />
        ) : (
          <ProjectTimeline project={project} today={today} admin={project.mayPlan} mayOpen={mayOpen} onOpen={setOpenTask} onAdd={setAdding} onEditPhase={setPhaseDialog} />
        )}
      </section>

      {printing && (
        <div className="hidden space-y-6 print:block" data-project-print>
          <RisksSection project={project} onAdd={() => undefined} onEdit={() => undefined} />
          <PeopleSection project={project} />
        </div>
      )}

      <SectionPanel onClose={() => setPanel(null)}>
        {panel === "purpose" && <PurposeSection project={project} onAddLink={() => items.open("link")} onEditLink={(item) => items.open("link", item)} />}
        {panel === "scope" && <ScopeSection project={project} />}
        {panel === "evaluation" && <EvaluationSection project={project} onAdd={() => items.open("criterion")} onEdit={(item) => items.open("criterion", item)} onDecide={() => setDeciding(true)} />}
        {panel === "deliverables" && <DeliverablesSection project={project} onAdd={() => items.open("deliverable")} onEdit={(item) => items.open("deliverable", item)} />}
        {panel === "risks" && <RisksSection project={project} onAdd={() => items.open("risk")} onEdit={(item) => items.open("risk", item)} />}
        {panel === "people" && <PeopleSection project={project} />}
        {panel === "updates" && <UpdatesSection project={project} me={me.id} />}
      </SectionPanel>

      {editing && <ProjectDialog project={project} onClose={() => setEditing(false)} />}
      {deciding && <RecommendationDialog project={project} onClose={() => setDeciding(false)} />}
      {items.dialog && <ItemDialog projectId={project.id} kind={items.dialog.kind} item={items.dialog.item} onClose={items.close} />}
      {phaseDialog && <PhaseDialog projectId={project.id} phase={phaseDialog === "new" ? undefined : phaseDialog} onClose={() => setPhaseDialog(null)} />}
      {adding && <TaskDialog start={{ projectId: project.id, ...adding }} onClose={() => setAdding(null)} />}
      {openTask !== null && <TaskSheet id={openTask} manager={project.mayPlan} onClose={() => setOpenTask(null)} />}
    </div>
  );
}

/** The project as its form saves it, for a change of one thing (its status, say). */
const editable = (p: ProjectDetail) => ({
  name: p.name,
  description: p.description,
  ownerId: p.ownerId,
  status: p.status,
  type: p.type,
  priority: p.priority,
  health: p.health,
  startDate: p.startDate,
  dueDate: p.dueDate,
  inScope: p.inScope,
  outOfScope: p.outOfScope,
  budgetPlanned: p.budgetPlanned,
  budgetSpent: p.budgetSpent,
});

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{children}</dd>
    </div>
  );
}

/** While the page prints, the full report: set before the browser lays the page out for paper. */
function usePrinting() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);
  return printing;
}

/** A section in brief; it opens the whole section in a panel. */
function Tile({ icon: Icon, label, onOpen, className, children, ...rest }: { icon: ComponentType<{ className?: string }>; label: string; onOpen: () => void; className?: string; children: ReactNode } & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      className={cn(
        "group flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card/80 p-3.5 text-start text-sm shadow-xs transition-colors hover:border-primary/40 hover:bg-accent/50 focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
        className,
      )}
      {...rest}
    >
      <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
        <Icon className="size-4 shrink-0 text-primary" />
        <span className="min-w-0 flex-1 break-words">{label}</span>
        <ChevronRight className="size-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-0.5 rtl:rotate-180 rtl:group-hover:-translate-x-0.5" />
      </span>
      <span className="min-w-0 break-words">{children}</span>
    </button>
  );
}

/** The project's sections in brief, a tile each. */
function SummaryTiles({ project, onOpen }: { project: ProjectDetail; onOpen: (panel: PanelName) => void }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const openRisks = project.risks.filter((r) => !r.done);
  const worst = (["high", "medium", "low"] as const).find((level) => openRisks.some((r) => r.level === level));
  const delivered = project.deliverables.filter((d) => d.done).length;
  // Everyone on it: the owner, those named, and those with its tasks.
  const people = [
    ...new Map<string, { name: string; userId?: string | null; employeeId?: number | null }>([
      ...(project.ownerName ? [[`u${project.ownerId}`, { name: project.ownerName, userId: project.ownerId }] as const] : []),
      ...project.people.map((p) => [`e${p.employeeId}`, { name: p.name, employeeId: p.employeeId }] as const),
      ...project.tasks.filter((x) => x.assigneeId).map((x) => [`u${x.assigneeId}`, { name: x.assigneeName ?? "", userId: x.assigneeId }] as const),
    ]).values(),
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6 print:hidden" data-tiles>
      <Tile icon={Target} label={t("purpose")} onOpen={() => onOpen("purpose")} className="col-span-2" data-tile="purpose">
        <span className="line-clamp-2 font-medium" dir="auto">
          {project.description || <span className="font-normal text-muted-foreground">{t("noPurpose")}</span>}
        </span>
        <span className="mt-1 block text-xs text-muted-foreground">
          {t("linkCount", { count: project.links.length })}
        </span>
      </Tile>
      <Tile icon={ListChecks} label={t("scope")} onOpen={() => onOpen("scope")} data-tile="scope">
        <span className="font-medium">{t("scopeCounts", { in: project.inScope.length, out: project.outOfScope.length })}</span>
        {project.inScope[0] && <span className="mt-1 line-clamp-1 block text-xs text-muted-foreground" dir="auto">{project.inScope[0]}</span>}
      </Tile>
      {project.type === "evaluation" ? (
        <Tile icon={ClipboardCheck} label={t("evaluation")} onOpen={() => onOpen("evaluation")} data-tile="evaluation">
          <span className="font-medium tabular-nums">{project.evaluation ? t("scoreShort", { score: format.number(project.evaluation.outOf5), percent: project.evaluation.percent }) : t("notScoredYet")}</span>
          {project.recommendation && (
            <span className="mt-1 block">
              <StatusBadge tone={RECOMMENDATION_TONE[project.recommendation]}>{t(`recommendations.${project.recommendation}`)}</StatusBadge>
            </span>
          )}
        </Tile>
      ) : (
        <Tile icon={ClipboardCheck} label={t("deliverables")} onOpen={() => onOpen("deliverables")} data-tile="deliverables">
          <span className="font-medium">
            {project.deliverables.length ? t("deliveredCount", { done: format.number(delivered), total: format.number(project.deliverables.length) }) : t("noDeliverablesShort")}
          </span>
        </Tile>
      )}
      <Tile icon={ShieldAlert} label={t("risks")} onOpen={() => onOpen("risks")} data-tile="risks">
        <span className="flex flex-wrap items-center gap-2 font-medium">
          {t("openRisks", { count: openRisks.length })}
          {worst && <StatusBadge tone={worst === "high" ? "danger" : worst === "medium" ? "warning" : "neutral"}>{t(`items.levels.${worst}`)}</StatusBadge>}
        </span>
      </Tile>
      <Tile icon={Users} label={t("people")} onOpen={() => onOpen("people")} data-tile="people">
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse">
            {people.slice(0, 3).map((p, i) => (
              <span key={i} className="rounded-full ring-2 ring-card">
                <PersonAvatar name={p.name} userId={p.userId} employeeId={p.employeeId} size="md" />
              </span>
            ))}
          </span>
          <span className="font-medium">{t("peopleCount", { count: people.length })}</span>
        </span>
      </Tile>
    </div>
  );
}

/** The newest update or decision in one line, with the way to all of them. */
function LatestUpdate({ project, onOpen }: { project: ProjectDetail; onOpen: () => void }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const latest = project.updates[0];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border bg-card/60 px-3.5 py-2.5 text-sm print:hidden" data-latest-update={latest?.kind ?? "none"}>
      <MessageSquare className="size-4 shrink-0 text-primary" aria-hidden />
      {latest ? (
        <p className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold">{latest.kind === "decision" ? t("latestDecision") : t("latestUpdate")}</span>
          <PersonAvatar name={latest.userName} userId={latest.userId} />
          <span className="font-medium">{latest.userName}:</span>
          <span className="min-w-0 line-clamp-1 break-words" dir="auto">
            {latest.body}
          </span>
          <span className="text-xs text-muted-foreground">{format.relative(latest.createdAt)}</span>
        </p>
      ) : (
        <p className="min-w-0 flex-1 text-muted-foreground">{t("noUpdates")}</p>
      )}
      <Button variant="ghost" size="sm" className="ms-auto h-auto py-1 whitespace-normal" onClick={onOpen} aria-haspopup="dialog">
        <FileText />
        {latest ? t("allUpdates", { count: project.updates.length }) : t("postUpdate")}
      </Button>
    </div>
  );
}
