"use client";

import { ChevronDown, ChevronUp, Lock, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { DeleteRecord } from "@/components/delete-record";
import { Person } from "@/components/person";
import { StatusBadge } from "@/components/status-badge";
import { TaskStatusBadge } from "@/components/team/task-bits";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { api } from "@/lib/api";
import type { ProjectDetail, ProjectPhase } from "@/lib/api-types";
import { workdaysIn } from "@/lib/dates";
import { formatWith } from "@/lib/format";
import { cn } from "@/lib/utils";

export type ProjectTask = ProjectDetail["tasks"][number];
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

/**
 * Friday and Saturday shaded across a row of the timeline, so the working days stand out; left out
 * on a timeline so long that a day is too thin to see.
 */
function weekendShade(range: Range, rtl: boolean) {
  if (!range || range.days > 200) return undefined;
  const width = 100 / range.days;
  const firstDay = new Date(range.from).getUTCDay();
  const stops = Array.from({ length: 7 }, (_, k) => {
    const weekend = [5, 6].includes((firstDay + k) % 7);
    const colour = weekend ? "color-mix(in oklab, var(--muted-foreground) 9%, transparent)" : "transparent";
    return `${colour} ${k * width}% ${(k + 1) * width}%`;
  });
  return { backgroundImage: `repeating-linear-gradient(to ${rtl ? "left" : "right"}, ${stops.join(", ")})` };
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
 * The project's phases, in order, as bands on a timeline, each with its tasks as bars from their
 * start to their due date, and today's line. An Admin adds a task to a phase, and edits, moves and
 * removes phases. On a narrow screen the bars give way to the dates in words.
 */
export function ProjectTimeline({
  project,
  today,
  admin,
  mayOpen,
  onOpen,
  onAdd,
  onEditPhase,
}: {
  project: ProjectDetail;
  today: string;
  admin: boolean;
  mayOpen: (task: ProjectTask) => boolean;
  onOpen: (id: number) => void;
  onAdd: (start: { phaseId: number | null; startDate: string | null; dueDate: string | null }) => void;
  onEditPhase: (phase: ProjectPhase) => void;
}) {
  const t = useTranslations("projects");
  const range = rangeOf(project, today);
  const loose = project.tasks.filter((x) => x.phaseId === null);
  return (
    <div className="@container overflow-hidden rounded-xl border bg-card" data-timeline>
      <Scale range={range} today={today} />
      {project.phases.length === 0 && loose.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">{t("noPhases")}</p>}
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
          onOpen={onOpen}
          onAdd={() => onAdd({ phaseId: phase.id, startDate: phase.startDate, dueDate: phase.endDate })}
          onEdit={() => onEditPhase(phase)}
        />
      ))}
      {loose.length > 0 && (
        <PhaseBlock phase={null} tasks={loose} range={range} today={today} admin={admin} mayOpen={mayOpen} onOpen={onOpen} onAdd={() => onAdd({ phaseId: null, startDate: null, dueDate: null })} />
      )}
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
  tasks: ProjectTask[];
  range: Range;
  today: string;
  admin: boolean;
  first?: boolean;
  last?: boolean;
  mayOpen: (task: ProjectTask) => boolean;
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
  const dates =
    phase?.startDate && phase.endDate
      ? `${format.date(phase.startDate)} – ${format.date(phase.endDate)} · ${t("projects.workingDays", { count: workdaysIn(phase.startDate, phase.endDate).length })}`
      : phase
        ? t("projects.noDates")
        : null;
  const shade = weekendShade(range, useLocale() === "ar");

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
        <div className="relative hidden h-7 @3xl:block" aria-hidden style={shade}>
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
                  {task.startDate && task.dueDate && task.dueDate >= task.startDate && (
                    <span className="tabular-nums">{t("projects.workingDays", { count: workdaysIn(task.startDate, task.dueDate).length })}</span>
                  )}
                </div>
              </div>
              <div className="relative hidden h-6 @3xl:block" style={shade}>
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

