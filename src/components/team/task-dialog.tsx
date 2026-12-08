"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useLocale, useTranslations } from "next-intl";
import { useForm, useWatch } from "react-hook-form";
import { useEffect } from "react";
import { toast } from "sonner";
import type { z } from "zod";
import { MultiComboboxField, DateField, FormDialog, SelectField, SwitchField, TextareaField, TextField } from "@/components/form";
import { Person } from "@/components/person";
import { DeleteRecord } from "@/components/delete-record";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { api } from "@/lib/api";
import type { Project, ProjectDetail, TeamAssignee, TeamTask } from "@/lib/api-types";
import { useFormat } from "@/hooks/use-format";
import { isWeekend } from "@/lib/dates";
import { formatWith } from "@/lib/format";
import { withinPhase } from "@/lib/projects";
import { REQUESTERS, TASK_PRIORITIES, teamTaskCreate, teamTaskInput, type TeamTaskCreate, type TeamTaskInput } from "@/lib/team";

/**
 * A new task, or a change to one: the Admins' own. A new one may be given to several members at
 * once, each getting a copy of their own; a change is to one member's copy.
 */
export function TaskDialog({
  task,
  start,
  onClose,
  onSaved,
}: {
  task?: TeamTask;
  /** A new task begun from a project's phase: in it, and dated as it is. */
  start?: { projectId: number; phaseId: number | null; startDate: string | null; dueDate: string | null };
  onClose: () => void;
  onSaved?: (id: number) => void;
}) {
  const t = useTranslations("team");
  const locale = useLocale();
  const { data: people = [] } = useApi<TeamAssignee[]>("/team/assignees");
  const { data: projects = [] } = useApi<Project[]>("/projects");
  const format = useFormat();
  // One form for both: a new task names its members, a change its one member.
  type Values = z.input<typeof teamTaskInput> & { assigneeIds?: string[] };
  const form = useForm<Values, unknown, TeamTaskInput & TeamTaskCreate>({
    resolver: zodResolver((task ? teamTaskInput : teamTaskCreate) as typeof teamTaskInput) as never,
    defaultValues: task
      ? {
          title: task.title,
          description: task.description,
          assigneeId: task.assigneeId ?? "",
          requester: task.requester,
          requesterName: task.requesterName,
          priority: task.priority,
          dueDate: task.dueDate,
          confidential: task.confidential,
          projectId: task.projectId,
          phaseId: task.phaseId,
          startDate: task.startDate,
        }
      : { title: "", assigneeIds: [], requester: "it_manager", priority: "medium", confidential: false, ...start },
  });
  const requester = useWatch({ control: form.control, name: "requester" });
  // A date on Friday or Saturday is allowed, but said: it is not a working day.
  const [startDate, dueDate] = useWatch({ control: form.control, name: ["startDate", "dueDate"] });
  const weekendNote = (day: string | null | undefined) =>
    day && /^\d{4}-\d{2}-\d{2}$/.test(day) && isWeekend(day) ? t("weekendDay", { day: formatWith(`${day}T00:00:00Z`, locale, { weekday: "long", timeZone: "UTC" }) }) : undefined;
  // A project's phases, once a project is chosen; choosing another project clears the phase.
  const projectId = useWatch({ control: form.control, name: "projectId" });
  const { data: project } = useApi<ProjectDetail>(projectId ? `/projects/${projectId}` : null);
  const phases = projectId && project?.id === Number(projectId) ? project.phases : [];
  const phaseId = useWatch({ control: form.control, name: "phaseId" });
  useEffect(() => {
    if (!projectId && phaseId) form.setValue("phaseId", null);
    else if (phaseId && project?.id === Number(projectId) && !project.phases.some((ph) => ph.id === phaseId)) form.setValue("phaseId", null);
  }, [projectId, phaseId, project, form]);
  const save = useApiMutation(
    (values: TeamTaskInput & TeamTaskCreate) =>
      task ? api<TeamTask & { created?: number }>(`/team/tasks/${task.id}`, { method: "PUT", body: values }) : api<TeamTask & { created: number }>("/team/tasks", { body: values }),
    {
      form,
      onSuccess: (saved) => {
        toast.success(saved.created && saved.created > 1 ? t("savedForMany", { count: saved.created }) : t("saved"));
        onSaved?.(saved.id);
        onClose();
      },
    },
  );
  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={task ? t("editTask") : t("newTask")}
      form={form}
      onSubmit={(v) => {
        // Dates outside the chosen phase: said at once, on the field (the server holds to it too).
        const phase = phases.find((ph) => ph.id === v.phaseId);
        if (phase && !withinPhase(v, phase)) {
          const field = v.startDate && phase.startDate && v.startDate < phase.startDate ? "startDate" : "dueDate";
          form.setError(field, { message: "validation.outsidePhase" });
          return;
        }
        save.mutate(v);
      }}
      pending={save.isPending}
      wide
      extra={task && <DeleteRecord path={`/team/tasks/${task.id}`} name={task.title} onDeleted={onClose} labels={{ action: t("deleteTask"), confirm: t("deleteConfirm", { title: task.title }), done: t("deleted") }} />}
    >
      <TextField name="title" label={t("taskTitle")} />
      <TextareaField name="description" label={t("taskDescription")} optional rows={3} />
      {!task && (
        <MultiComboboxField
          name="assigneeIds"
          label={t("assignees")}
          description={t("assigneesHint")}
          placeholder={t("assigneesPlaceholder")}
          options={people.map((p) => ({ value: p.id, label: p.name }))}
          render={(o) => <Person name={o.label} userId={String(o.value)} />}
        />
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {task && <SelectField name="assigneeId" label={t("assignee")} options={people.map((p) => ({ value: p.id, label: p.name }))} />}
        <SelectField name="priority" label={t("priority")} options={TASK_PRIORITIES.map((p) => ({ value: p, label: t(`priorities.${p}`) }))} />
        <SelectField name="requester" label={t("requester")} options={REQUESTERS.map((r) => ({ value: r, label: t(`requesters.${r}`) }))} />
        {(requester === "executive" || requester === "other") && <TextField name="requesterName" label={t("requesterName")} description={t("requesterNameHint")} />}
        <SelectField name="projectId" label={t("project")} options={projects.map((p) => ({ value: p.id, label: p.name }))} optional />
        {phases.length > 0 && (
          <SelectField
            name="phaseId"
            label={t("phase")}
            note={t("phaseNote")}
            options={phases.map((ph) => ({ value: ph.id, label: ph.startDate && ph.endDate ? `${ph.name} (${format.date(ph.startDate)} – ${format.date(ph.endDate)})` : ph.name }))}
            optional
          />
        )}
        <DateField name="startDate" label={t("startDate")} optional note={weekendNote(startDate)} />
        <DateField name="dueDate" label={t("dueDate")} optional note={weekendNote(dueDate)} />
      </div>
      <SwitchField name="confidential" label={t("confidential")} description={t("confidentialHint")} />
    </FormDialog>
  );
}
