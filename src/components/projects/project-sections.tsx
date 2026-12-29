"use client";

import { Editors } from "@/components/read-only";
import { zodResolver } from "@hookform/resolvers/zod";
import { ChevronDown, ChevronUp, ExternalLink, Gavel, Lock, MessageSquare, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { createContext, useContext, useId, useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { AttachmentList } from "@/components/attachments";
import { ComboboxField, FormDialog, SelectField, SwitchField, TextareaField, TextField } from "@/components/form";
import { Person, PersonAvatar } from "@/components/person";
import { StatusBadge, type Tone } from "@/components/status-badge";
import { TaskProgress } from "@/components/team/task-bits";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { api } from "@/lib/api";
import type { Employee, ProjectDetail } from "@/lib/api-types";
import { PROJECT_RISK_LEVELS, RECOMMENDATIONS, STAKEHOLDER_ROLES, type ProjectHealth, type ProjectItemKind, type Recommendation } from "@/lib/domain";
import { projectItemInput, recommendationInput, stakeholderInput } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import type { ProjectTask } from "./project-timeline";

type Item = ProjectDetail["criteria"][number];

export const HEALTH_TONE: Record<ProjectHealth, Tone> = { on_track: "success", at_risk: "warning", off_track: "danger" };
export const RECOMMENDATION_TONE: Record<Recommendation, Tone> = { adopt: "success", adopt_with_conditions: "warning", do_not_adopt: "danger" };
const RISK_TONE = { low: "neutral", medium: "warning", high: "danger" } as const;

/** Where a section shows: in a panel from the side (closed with `onClose`), or else in the printed report. */
const Panel = createContext<{ onClose: () => void } | null>(null);

/** Shows the section inside it as a panel sliding in from the side, as the checklists do. */
export function SectionPanel({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return <Panel.Provider value={{ onClose }}>{children}</Panel.Provider>;
}

/**
 * A section of the project: its title, an optional action beside it, and what it holds. On screen it
 * is a panel from the side; in the printed report, a block of the page.
 */
export function Section({ title, description, action, children, className, ...rest }: { title: string; description?: string; action?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, string>) {
  const panel = useContext(Panel);
  const locale = useLocale();
  if (panel) {
    return (
      <Sheet open onOpenChange={(open) => !open && panel.onClose()}>
        <SheetContent
          side={locale === "ar" ? "left" : "right"}
          className={cn("w-full overflow-y-auto data-[side=left]:sm:max-w-xl data-[side=right]:sm:max-w-xl", className)}
          // Without a description, say so, or the panel warns of one missing.
          {...(description ? {} : { "aria-describedby": undefined })}
          {...rest}
        >
          <SheetHeader className="pe-12">
            <SheetTitle className="text-lg">{title}</SheetTitle>
            {description && <SheetDescription>{description}</SheetDescription>}
          </SheetHeader>
          {action && <div className="flex flex-wrap gap-2 px-4">{action}</div>}
          <div className="px-4 pb-6">{children}</div>
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <section className={cn("break-inside-avoid space-y-3", className)} {...rest}>
      <div className="space-y-0.5">
        <h2 className="text-lg font-semibold">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  );
}

// ---------------------------------------------------------------- lines of the project's lists

/** Edit, move or remove a line of one of the project's lists. */
function ItemMenu({ item, first, last, onEdit }: { item: Item; first: boolean; last: boolean; onEdit: () => void }) {
  const t = useTranslations("projects.items");
  const move = useApiMutation((direction: "up" | "down") => api(`/project-items/${item.id}/move`, { body: { direction } }));
  const remove = useApiMutation(() => api(`/project-items/${item.id}`, { method: "DELETE" }), { success: t("removed") });
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t("actions", { name: item.title })}>
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="max-w-56 truncate">{item.title}</DropdownMenuLabel>
        <DropdownMenuItem onSelect={onEdit}>
          <Pencil />
          {t("edit")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={first} onSelect={() => move.mutate("up")}>
          <ChevronUp />
          {t("up")}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={last} onSelect={() => move.mutate("down")}>
          <ChevronDown />
          {t("down")}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => remove.mutate(undefined)}>
          <Trash2 />
          {t("remove")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const SCORES = [1, 2, 3, 4, 5];

/** Adds a line to one of the project's lists, or changes `item`. */
export function ItemDialog({ projectId, kind, item, onClose }: { projectId: number; kind: ProjectItemKind; item?: Item; onClose: () => void }) {
  const t = useTranslations("projects.items");
  const form = useForm<z.input<typeof projectItemInput>, unknown, z.output<typeof projectItemInput>>({
    resolver: zodResolver(projectItemInput),
    defaultValues: item
      ? { kind, title: item.title, detail: item.detail, weight: item.weight, score: item.score, notes: item.notes, url: item.url, level: item.level, done: item.done }
      : { kind, title: "", weight: kind === "criterion" ? 1 : null, level: kind === "risk" ? "medium" : null, done: false },
  });
  const save = useApiMutation(
    (values: z.output<typeof projectItemInput>) => (item ? api(`/project-items/${item.id}`, { method: "PATCH", body: values }) : api(`/projects/${projectId}/items`, { body: values })),
    { form, success: t("saved"), onSuccess: onClose },
  );
  return (
    <FormDialog open onOpenChange={onClose} title={item ? t(`edit_${kind}`) : t(`add_${kind}`)} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <TextField name="title" label={t(`title_${kind}`)} />
      {kind === "link" ? (
        <TextField name="url" label={t("url")} type="url" dir="ltr" placeholder="https://" />
      ) : (
        <TextareaField name="detail" label={t(`detail_${kind}`)} rows={2} optional />
      )}
      {kind === "criterion" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField name="weight" label={t("weight")} description={t("weightHint")} options={SCORES.map((n) => ({ value: n, label: t(`weights.${n}` as "weights.1") }))} />
            <SelectField name="score" label={t("score")} description={t("scoreHint")} options={SCORES.map((n) => ({ value: n, label: t(`scores.${n}` as "scores.1") }))} optional />
          </div>
          <TextareaField name="notes" label={t("notes")} rows={2} optional />
        </>
      )}
      {kind === "risk" && <SelectField name="level" label={t("level")} options={PROJECT_RISK_LEVELS.map((l) => ({ value: l, label: t(`levels.${l}`) }))} />}
      {(kind === "deliverable" || kind === "risk") && <SwitchField name="done" label={kind === "risk" ? t("closed") : t("delivered")} />}
    </FormDialog>
  );
}

// ---------------------------------------------------------------- purpose, links and documents; scope

export function PurposeSection({ project, onAddLink, onEditLink }: { project: ProjectDetail; onAddLink: () => void; onEditLink: (item: Item) => void }) {
  const t = useTranslations("projects");
  return (
    <Section title={t("purpose")} data-section="purpose">
      <div className="space-y-5">
        <p className="text-sm leading-relaxed whitespace-pre-line" dir="auto">
          {project.description || <span className="text-muted-foreground">{t("noPurpose")}</span>}
        </p>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">{t("links")}</h3>
            {project.mayEdit && (
              <Button variant="ghost" size="sm" onClick={onAddLink}>
                <Plus />
                {t("items.add_link")}
              </Button>
            )}
          </div>
          {project.links.length === 0 && <p className="text-sm text-muted-foreground">{t("noLinks")}</p>}
          <ul className="space-y-1.5">
            {project.links.map((link, i) => (
              <li key={link.id} className="flex items-center gap-2">
                <ExternalLink className="size-4 shrink-0 text-primary" aria-hidden />
                <a href={link.url ?? "#"} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 text-sm font-medium break-all text-primary hover:underline">
                  {link.title}
                </a>
                {project.mayEdit && <ItemMenu item={link} first={i === 0} last={i === project.links.length - 1} onEdit={() => onEditLink(link)} />}
              </li>
            ))}
          </ul>
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t("documents")}</h3>
          <AttachmentList entity="project" entityId={project.id} readOnly={!project.mayEdit} />
        </div>
      </div>
    </Section>
  );
}

export function ScopeSection({ project }: { project: ProjectDetail }) {
  const t = useTranslations("projects");
  const list = (title: string, lines: string[], tone: "in" | "out") => (
    <div className="space-y-2">
      <h3 className={cn("text-sm font-semibold", tone === "in" ? "text-success" : "text-muted-foreground")}>{title}</h3>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("scopeEmpty")}</p>
      ) : (
        <ul className="space-y-1.5 text-sm">
          {lines.map((line, i) => (
            <li key={i} className="flex gap-2" dir="auto">
              <span aria-hidden className={cn("mt-2 size-1.5 shrink-0 rounded-full", tone === "in" ? "bg-success" : "bg-muted-foreground/60")} />
              {line}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  return (
    <Section title={t("scope")} description={project.mayEdit ? t("scopeHint") : undefined} data-section="scope">
      <div className="grid gap-6 sm:grid-cols-2">
        {list(t("inScope"), project.inScope, "in")}
        {list(t("outOfScope"), project.outOfScope, "out")}
      </div>
    </Section>
  );
}

// ---------------------------------------------------------------- evaluation; deliverables

export function EvaluationSection({ project, onAdd, onEdit, onDecide }: { project: ProjectDetail; onAdd: () => void; onEdit: (item: Item) => void; onDecide: () => void }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const score = project.evaluation;
  return (
    <Section
      title={t("evaluation")}
      description={t("evaluationHint")}
      data-section="evaluation"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {score && (
            <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary tabular-nums" data-score>
              {t("score", { score: format.number(score.outOf5), percent: score.percent })}
            </span>
          )}
          {project.mayEdit && (
            <Button size="sm" variant="outline" onClick={onAdd}>
              <Plus />
              {t("items.add_criterion")}
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5">
        {project.criteria.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noCriteria")}</p>
        ) : (
          <div className="overflow-hidden rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-start">
                <tr>
                  <th scope="col" className="p-2.5 text-start font-semibold">{t("area")}</th>
                  <th scope="col" className="hidden p-2.5 text-start font-semibold md:table-cell">{t("whatToReview")}</th>
                  <th scope="col" className="p-2.5 text-center font-semibold">{t("weight")}</th>
                  <th scope="col" className="p-2.5 text-center font-semibold">{t("scoreCol")}</th>
                  {project.mayEdit && <th scope="col"><span className="sr-only">{t("items.actionsCol")}</span></th>}
                </tr>
              </thead>
              <tbody>
                {project.criteria.map((c, i) => (
                  <tr key={c.id} className="border-t align-top" data-criterion={c.title}>
                    <th scope="row" className="p-2.5 text-start font-semibold">
                      <span className="block break-words">{c.title}</span>
                      {/* On a phone, what to review sits under the area. */}
                      {c.detail && <span className="mt-1 block font-normal text-muted-foreground md:hidden">{c.detail}</span>}
                      {c.notes && <span className="mt-1 block text-xs font-normal text-muted-foreground italic">{c.notes}</span>}
                    </th>
                    <td className="hidden p-2.5 text-muted-foreground md:table-cell">{c.detail}</td>
                    <td className="p-2.5 text-center tabular-nums">×{c.weight ?? 1}</td>
                    <td className="p-2.5 text-center">
                      {c.score ? <ScoreDots score={c.score} /> : <span className="text-xs text-muted-foreground">{t("notScored")}</span>}
                    </td>
                    {project.mayEdit && (
                      <td className="p-1.5 text-end">
                        <ItemMenu item={c} first={i === 0} last={i === project.criteria.length - 1} onEdit={() => onEdit(c)} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex flex-wrap items-start justify-between gap-3 rounded-lg border bg-muted/30 p-4" data-recommendation>
          <div className="min-w-0 space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold">
              <Gavel className="size-4 text-muted-foreground" aria-hidden />
              {t("recommendation")}
            </h3>
            {project.recommendation ? (
              <>
                <StatusBadge tone={RECOMMENDATION_TONE[project.recommendation]}>{t(`recommendations.${project.recommendation}`)}</StatusBadge>
                {project.recommendationNote && <p className="text-sm" dir="auto">{project.recommendationNote}</p>}
                {project.decidedByName && project.decidedAt && (
                  <p className="text-xs text-muted-foreground">{t("decidedBy", { name: project.decidedByName, date: format.date(project.decidedAt) })}</p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">{t("noRecommendation")}</p>
            )}
          </div>
          {project.mayEdit && (
            <Button size="sm" variant="outline" onClick={onDecide}>
              {project.recommendation ? t("changeRecommendation") : t("recordRecommendation")}
            </Button>
          )}
        </div>
      </div>
    </Section>
  );
}

/** A score of 1 to 5 as five dots, with the number for screen readers. */
function ScoreDots({ score }: { score: number }) {
  const t = useTranslations("projects");
  return (
    <span className="inline-flex items-center gap-0.5" title={t("scoreOf", { score })}>
      {SCORES.map((n) => (
        <span key={n} aria-hidden className={cn("size-2 rounded-full", n <= score ? "bg-primary" : "bg-muted-foreground/25")} />
      ))}
      <span className="sr-only">{t("scoreOf", { score })}</span>
    </span>
  );
}

export function RecommendationDialog({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const t = useTranslations("projects");
  const form = useForm<z.input<typeof recommendationInput>, unknown, z.output<typeof recommendationInput>>({
    resolver: zodResolver(recommendationInput),
    defaultValues: { recommendation: project.recommendation, note: project.recommendationNote },
  });
  const save = useApiMutation((values: z.output<typeof recommendationInput>) => api(`/projects/${project.id}/recommendation`, { method: "PUT", body: values }), {
    form,
    success: t("recommendationSaved"),
    onSuccess: onClose,
  });
  return (
    <FormDialog open onOpenChange={onClose} title={t("recommendation")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <SelectField name="recommendation" label={t("recommendation")} options={RECOMMENDATIONS.map((r) => ({ value: r, label: t(`recommendations.${r}`) }))} optional />
      <TextareaField name="note" label={t("recommendationNote")} rows={3} optional />
    </FormDialog>
  );
}

export function DeliverablesSection({ project, onAdd, onEdit }: { project: ProjectDetail; onAdd: () => void; onEdit: (item: Item) => void }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const tick = useApiMutation((item: Item) => api(`/project-items/${item.id}`, { method: "PATCH", body: { ...item, done: !item.done } }));
  const done = project.deliverables.filter((d) => d.done).length;
  return (
    <Section
      title={t("deliverables")}
      description={project.deliverables.length ? t("deliveredCount", { done: format.number(done), total: format.number(project.deliverables.length) }) : t("deliverablesHint")}
      data-section="deliverables"
      action={
        project.mayEdit && (
          <Button size="sm" variant="outline" onClick={onAdd}>
            <Plus />
            {t("items.add_deliverable")}
          </Button>
        )
      }
    >
      {project.deliverables.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noDeliverables")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {project.deliverables.map((d, i) => (
            <li key={d.id} className="flex items-start gap-3 p-3">
              <Checkbox
                className="mt-0.5"
                checked={d.done}
                disabled={!project.mayEdit || tick.isPending}
                onCheckedChange={() => tick.mutate(d)}
                aria-label={t("deliveredLabel", { name: d.title })}
              />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm font-medium break-words", d.done && "text-muted-foreground line-through")}>{d.title}</p>
                {d.detail && <p className="text-xs text-muted-foreground">{d.detail}</p>}
              </div>
              {project.mayEdit && <ItemMenu item={d} first={i === 0} last={i === project.deliverables.length - 1} onEdit={() => onEdit(d)} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

// ---------------------------------------------------------------- tasks as a board

const COLUMNS = ["todo", "in_progress", "done"] as const;

/** The project's tasks in three columns; "Done" holds those to review and those confirmed. */
export function ProjectBoard({ tasks, today, mayOpen, onOpen }: { tasks: ProjectTask[]; today: string; mayOpen: (task: ProjectTask) => boolean; onOpen: (id: number) => void }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const of = (column: (typeof COLUMNS)[number]) => tasks.filter((x) => (column === "done" ? x.status === "done" || x.status === "confirmed" : x.status === column));
  return (
    <div className="@container" data-project-board>
      <div className="grid grid-cols-1 gap-4 @3xl:grid-cols-3">
        {COLUMNS.map((column) => {
          const list = of(column);
          return (
            <section key={column} aria-label={t(`columns.${column}`)} className="min-w-0 rounded-xl border bg-muted/30" data-column={column}>
              <h3 className="flex items-center justify-between border-b px-4 py-3 text-sm font-semibold">
                {t(`columns.${column}`)}
                <span className="text-muted-foreground tabular-nums">{format.number(list.length)}</span>
              </h3>
              <ul className="space-y-2 p-3">
                {list.map((task) => {
                  const late = task.status !== "confirmed" && !!task.dueDate && task.dueDate < today;
                  return (
                    <li key={task.id} className="space-y-2 rounded-lg border bg-card p-3 shadow-xs" data-project-task={task.id}>
                      <div className="flex items-start justify-between gap-2">
                        {mayOpen(task) ? (
                          <button type="button" onClick={() => onOpen(task.id)} className="min-w-0 text-start text-sm font-medium break-words hover:text-primary">
                            {task.title}
                          </button>
                        ) : (
                          <span className="min-w-0 text-sm font-medium break-words">{task.title}</span>
                        )}
                        {task.confidential && <Lock className="size-3.5 shrink-0 text-danger" aria-label={t("confidential")} />}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                        {task.assigneeName ? <Person name={task.assigneeName} userId={task.assigneeId} /> : t("unassigned")}
                        {task.dueDate && <span className={cn(late && "font-medium text-danger")}>{format.date(task.dueDate)}</span>}
                        {task.status === "done" && <StatusBadge tone="warning">{t("toReview")}</StatusBadge>}
                        {task.status === "confirmed" && <StatusBadge tone="success">{t("confirmed")}</StatusBadge>}
                      </div>
                      <TaskProgress value={task.progress} done={task.status === "confirmed"} />
                    </li>
                  );
                })}
                {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{t("noTasks")}</li>}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- risks; people

export function RisksSection({ project, onAdd, onEdit }: { project: ProjectDetail; onAdd: () => void; onEdit: (item: Item) => void }) {
  const t = useTranslations("projects");
  const open = project.risks.filter((r) => !r.done);
  return (
    <Section
      title={t("risks")}
      description={t("openRisks", { count: open.length })}
      data-section="risks"
      action={
        project.mayEdit && (
          <Button size="sm" variant="outline" onClick={onAdd}>
            <Plus />
            {t("items.add_risk")}
          </Button>
        )
      }
    >
      {project.risks.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("noRisks")}</p>
      ) : (
        <ul className="space-y-2">
          {project.risks.map((r, i) => (
            <li key={r.id} className={cn("flex items-start gap-3 rounded-lg border p-3", r.done && "opacity-60")}>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  {r.level && <StatusBadge tone={RISK_TONE[r.level]}>{t(`items.levels.${r.level}`)}</StatusBadge>}
                  {r.done && <StatusBadge tone="neutral">{t("items.closed")}</StatusBadge>}
                  <span className="text-sm font-medium break-words">{r.title}</span>
                </div>
                {r.detail && <p className="text-xs text-muted-foreground">{r.detail}</p>}
              </div>
              {project.mayEdit && <ItemMenu item={r} first={i === 0} last={i === project.risks.length - 1} onEdit={() => onEdit(r)} />}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export function PeopleSection({ project }: { project: ProjectDetail }) {
  const t = useTranslations("projects");
  const [adding, setAdding] = useState(false);
  const remove = useApiMutation((id: number) => api(`/project-people/${id}`, { method: "DELETE" }));
  // Who does its tasks, from the tasks themselves.
  const team = [...new Map(project.tasks.filter((x) => x.assigneeId).map((x) => [x.assigneeId!, x.assigneeName ?? ""])).entries()];
  return (
    <Section
      title={t("people")}
      data-section="people"
      action={
        project.mayEdit && (
          <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
            <Plus />
            {t("addPerson")}
          </Button>
        )
      }
    >
      <dl className="space-y-4 text-sm">
        <div className="space-y-1.5">
          <dt className="text-xs font-semibold text-muted-foreground uppercase">{t("owner")}</dt>
          <dd>{project.ownerName ? <Person name={project.ownerName} userId={project.ownerId} /> : "—"}</dd>
        </div>
        {STAKEHOLDER_ROLES.map((role) => {
          const people = project.people.filter((p) => p.role === role);
          if (people.length === 0) return null;
          return (
            <div key={role} className="space-y-1.5">
              <dt className="text-xs font-semibold text-muted-foreground uppercase">{t(`roles.${role}`)}</dt>
              {people.map((p) => (
                <dd key={p.id} className="flex items-center justify-between gap-2">
                  <span className="min-w-0">
                    <Person name={p.name} employeeId={p.employeeId} />
                    <span className="ms-7 block text-xs text-muted-foreground">{p.jobTitle}</span>
                  </span>
                  {project.mayEdit && (
                    <Button variant="ghost" size="icon-sm" aria-label={t("removePerson", { name: p.name })} onClick={() => remove.mutate(p.id)}>
                      <Trash2 />
                    </Button>
                  )}
                </dd>
              ))}
            </div>
          );
        })}
        {team.length > 0 && (
          <div className="space-y-1.5">
            <dt className="text-xs font-semibold text-muted-foreground uppercase">{t("team")}</dt>
            <dd className="flex flex-wrap gap-x-4 gap-y-2">
              {team.map(([id, name]) => (
                <Person key={id} name={name} userId={id} />
              ))}
            </dd>
          </div>
        )}
      </dl>
      {adding && <PersonDialog projectId={project.id} onClose={() => setAdding(false)} />}
    </Section>
  );
}

function PersonDialog({ projectId, onClose }: { projectId: number; onClose: () => void }) {
  const t = useTranslations("projects");
  const { data: employees = [] } = useApi<Employee[]>("/employees");
  const form = useForm<z.input<typeof stakeholderInput>, unknown, z.output<typeof stakeholderInput>>({
    resolver: zodResolver(stakeholderInput),
    defaultValues: { role: "informed" },
  });
  const save = useApiMutation((values: z.output<typeof stakeholderInput>) => api(`/projects/${projectId}/people`, { body: values }), { form, success: t("personAdded"), onSuccess: onClose });
  return (
    <FormDialog open onOpenChange={onClose} title={t("addPerson")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <ComboboxField
        name="employeeId"
        label={t("person")}
        options={employees.filter((e) => e.active).map((e) => ({ value: e.id, label: `${e.name} (${e.jobTitle})` }))}
      />
      <SelectField name="role" label={t("role")} options={STAKEHOLDER_ROLES.map((r) => ({ value: r, label: t(`roles.${r}`) }))} />
    </FormDialog>
  );
}

// ---------------------------------------------------------------- updates and decisions

export function UpdatesSection({ project, me }: { project: ProjectDetail; me: string }) {
  const t = useTranslations("projects");
  const format = useFormat();
  const ids = useId();
  const [text, setText] = useState("");
  const [decision, setDecision] = useState(false);
  const post = useApiMutation(() => api(`/projects/${project.id}/updates`, { body: { kind: decision ? "decision" : "update", body: text } }), {
    success: t("updatePosted"),
    onSuccess: () => {
      setText("");
      setDecision(false);
    },
  });
  const remove = useApiMutation((id: number) => api(`/project-updates/${id}`, { method: "DELETE" }));
  return (
    <Section title={t("updates")} description={t("updatesHint")} data-section="updates">
      <div className="space-y-5">
        <Editors>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) post.mutate(undefined);
          }}
        >
          <Label htmlFor={`${ids}-update`}>{t("newUpdate")}</Label>
          <Textarea id={`${ids}-update`} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={4000} placeholder={t("updatePlaceholder")} dir="auto" />
          <div className="flex flex-wrap items-center justify-between gap-2">
            {project.mayEdit ? (
              <div className="flex items-center gap-2">
                <Checkbox id={`${ids}-decision`} checked={decision} onCheckedChange={(v) => setDecision(v === true)} />
                <Label htmlFor={`${ids}-decision`} className="font-normal">
                  {t("isDecision")}
                </Label>
              </div>
            ) : (
              <span />
            )}
            <Button type="submit" size="sm" disabled={!text.trim() || post.isPending}>
              <MessageSquare />
              {t("postUpdate")}
            </Button>
          </div>
        </form>
        </Editors>
        {project.updates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("noUpdates")}</p>
        ) : (
          <ol className="space-y-3">
            {project.updates.map((u) => (
              <li key={u.id} className={cn("flex gap-3 rounded-lg p-3", u.kind === "decision" ? "border border-primary/30 bg-primary/5" : "bg-muted/40")} data-update={u.kind}>
                <PersonAvatar name={u.userName} userId={u.userId} size="md" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="font-semibold text-foreground">{u.userName}</span>
                    <time dateTime={u.createdAt}>{format.dateTime(u.createdAt)}</time>
                    {u.kind === "decision" && <StatusBadge tone="info">{t("decision")}</StatusBadge>}
                  </p>
                  <p className="text-sm whitespace-pre-line break-words" dir="auto">
                    {u.body}
                  </p>
                </div>
                {(u.userId === me || project.mayEdit) && (
                  <Button variant="ghost" size="icon-sm" aria-label={t("removeUpdate")} onClick={() => remove.mutate(u.id)}>
                    <Trash2 />
                  </Button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>
    </Section>
  );
}

/** The fields shown when choosing which kind of line to add. */
export function useItemDialog() {
  const [dialog, setDialog] = useState<{ kind: ProjectItemKind; item?: Item } | null>(null);
  return { dialog, open: (kind: ProjectItemKind, item?: Item) => setDialog({ kind, item }), close: () => setDialog(null) };
}

