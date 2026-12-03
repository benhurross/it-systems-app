"use client";

import { ArrowLeft, CalendarRange, Kanban, MoreHorizontal, Pencil, Plus, Printer } from "lucide-react";
import { useTranslations } from "next-intl";
import { use, useState, type ReactNode } from "react";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { EnumBadge } from "@/components/badges";
import { DeleteRecord } from "@/components/delete-record";
import { Person } from "@/components/person";
import { PhaseDialog, ProjectDialog } from "@/components/projects/project-dialogs";
import {
  DeliverablesSection,
  EvaluationSection,
  HEALTH_TONE,
  ItemDialog,
  PeopleSection,
  ProjectBoard,
  PurposeSection,
  RecommendationDialog,
  RisksSection,
  ScopeSection,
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

const DAY_MS = 86_400_000;

/**
 * A project, as the IT manager plans and follows one: why it is done and what it covers (with its
 * links and documents); for an evaluation, the areas scored and the recommendation, else what is to
 * be delivered; its dates, progress and budget; its tasks as a board or on a timeline of phases;
 * its risks and people; and the updates and decisions as they come. An Admin or its owner changes
 * it; only an Admin gives its tasks or deletes it. It prints as a one-page summary.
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

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <EnumBadge kind="projectStatus" value={project.status} />
            <StatusBadge tone={HEALTH_TONE[project.health]}>{t(`projects.health.${project.health}`)}</StatusBadge>
            {overdue && <StatusBadge tone="danger">{t("projects.overdue")}</StatusBadge>}
          </div>
          <h1 className="text-2xl font-semibold tracking-tight break-words sm:text-3xl">{project.name}</h1>
          <p className="text-sm text-muted-foreground">
            {t(`projects.types.${project.type}`)} · {t("projects.priorityIs", { priority: t(`projects.priorities.${project.priority}`) })}
          </p>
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

      {allFinished && project.status !== "completed" && project.mayEdit && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/40 bg-success-soft/50 p-4 text-sm print:hidden" role="status">
          <span className="font-medium">{t("projects.allDone")}</span>
          <Button size="sm" onClick={() => complete.mutate(project)} disabled={complete.isPending}>
            {t("projects.markCompleted")}
          </Button>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <PurposeSection project={project} onAddLink={() => items.open("link")} onEditLink={(item) => items.open("link", item)} />
        <ScopeSection project={project} />
      </div>

      {project.type === "evaluation" ? (
        <EvaluationSection project={project} onAdd={() => items.open("criterion")} onEdit={(item) => items.open("criterion", item)} onDecide={() => setDeciding(true)} />
      ) : (
        <DeliverablesSection project={project} onAdd={() => items.open("deliverable")} onEdit={(item) => items.open("deliverable", item)} />
      )}

      <Card className="py-4" data-summary>
        <CardContent className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <Fact label={t("projects.owner")}>{project.ownerName ? <Person name={project.ownerName} userId={project.ownerId} /> : "—"}</Fact>
          <Fact label={t("projects.start")}>{project.startDate ? format.date(project.startDate) : "—"}</Fact>
          <Fact label={t("projects.due")}>{project.dueDate ? format.date(project.dueDate) : "—"}</Fact>
          <Fact label={t("projects.daysLeftLabel")}>
            {daysLeft === null || project.status === "completed" ? (
              "—"
            ) : daysLeft >= 0 ? (
              t("projects.daysLeft", { count: daysLeft })
            ) : (
              <span className="text-danger">{t("projects.daysLate", { count: -daysLeft })}</span>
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
        </CardContent>
      </Card>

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

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <RisksSection project={project} onAdd={() => items.open("risk")} onEdit={(item) => items.open("risk", item)} />
        <PeopleSection project={project} />
      </div>

      <div className="print:hidden">
        <UpdatesSection project={project} me={me.id} />
      </div>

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
      <p className="text-muted-foreground">{label}</p>
      <div className="font-medium">{children}</div>
    </div>
  );
}
