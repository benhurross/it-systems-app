"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { DateField, FormDialog, NumberField, SelectField, TextareaField, TextField } from "@/components/form";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { canEdit } from "@/lib/permissions";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useApi, useApiMutation } from "@/hooks/use-api";
import { useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import type { Project, ProjectPhase, Staff } from "@/lib/api-types";
import { PROJECT_HEALTH, PROJECT_PRIORITIES, PROJECT_STATUSES, PROJECT_TYPES } from "@/lib/domain";
import { STARTING_PHASES } from "@/lib/projects";
import { phaseInput, projectInput } from "@/lib/schemas";

function useStaffOptions() {
  const { data: staff = [] } = useApi<Staff[]>("/staff");
  return staff.map((s) => ({ value: s.id, label: s.name }));
}

/**
 * Starts a project, or edits `project`. A new one starts with the usual phases, in the writer's
 * language, which can be renamed, removed or added to; their days are the project's, shared out.
 */
export function ProjectDialog({ project, onClose }: { project?: Project; onClose: () => void }) {
  const t = useTranslations();
  const router = useRouter();
  const staff = useStaffOptions();
  const ids = useId();
  const [phases, setPhases] = useState<string[]>(() => STARTING_PHASES.map((key) => t(`projects.startingPhases.${key}`)));
  const form = useForm<z.input<typeof projectInput>, unknown, z.output<typeof projectInput>>({
    resolver: zodResolver(projectInput),
    defaultValues: project
      ? {
          name: project.name,
          description: project.description,
          ownerId: project.ownerId,
          status: project.status,
          type: project.type,
          priority: project.priority,
          health: project.health,
          startDate: project.startDate,
          dueDate: project.dueDate,
          // One line each in the form.
          inScope: project.inScope.join("\n") as unknown as string[],
          outOfScope: project.outOfScope.join("\n") as unknown as string[],
          budgetPlanned: project.budgetPlanned,
          budgetSpent: project.budgetSpent,
        }
      : { name: "", status: "planned", type: "implementation", priority: "medium", health: "on_track", ownerId: null },
  });
  // Only an Admin gives a project another owner.
  const admin = canEdit(useCurrentUser().role, "manager");
  const save = useApiMutation(
    (values: z.output<typeof projectInput>) =>
      project
        ? api<{ id: number }>(`/projects/${project.id}`, { method: "PATCH", body: values })
        : api<{ id: number }>("/projects", { body: { ...values, phases: phases.map((p) => p.trim()).filter(Boolean) } }),
    {
      form,
      success: t("projects.saved"),
      onSuccess: (saved) => {
        onClose();
        if (!project) router.push(`/projects/${saved.id}`);
      },
    },
  );

  return (
    <FormDialog
      open
      onOpenChange={onClose}
      title={project ? t("projects.edit") : t("projects.new")}
      form={form}
      onSubmit={(values) => save.mutate(values)}
      pending={save.isPending}
      wide
    >
      <TextField name="name" label={t("projects.name")} />
      <TextareaField name="description" label={t("projects.purpose")} description={t("projects.purposeHint")} rows={3} optional />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField name="type" label={t("projects.type")} description={t("projects.typeHint")} options={PROJECT_TYPES.map((v) => ({ value: v, label: t(`projects.types.${v}`) }))} />
        {admin ? <SelectField name="ownerId" label={t("projects.owner")} options={staff} optional /> : <span />}
        <SelectField name="status" label={t("projects.status")} options={PROJECT_STATUSES.map((s) => ({ value: s, label: t(`enums.projectStatus.${s}`) }))} />
        <SelectField name="priority" label={t("projects.priority")} options={PROJECT_PRIORITIES.map((v) => ({ value: v, label: t(`projects.priorities.${v}`) }))} />
        <SelectField name="health" label={t("projects.healthLabel")} description={t("projects.healthHint")} options={PROJECT_HEALTH.map((v) => ({ value: v, label: t(`projects.health.${v}`) }))} />
        <span />
        <DateField name="startDate" label={t("projects.start")} optional />
        <DateField name="dueDate" label={t("projects.due")} optional />
        <TextareaField name="inScope" label={t("projects.inScope")} description={t("projects.oneLineEach")} rows={4} optional />
        <TextareaField name="outOfScope" label={t("projects.outOfScope")} description={t("projects.oneLineEach")} rows={4} optional />
        <NumberField name="budgetPlanned" label={t("projects.budgetPlanned")} min={0} optional />
        <NumberField name="budgetSpent" label={t("projects.budgetSpent")} min={0} optional />
      </div>
      {!project && (
        <fieldset className="space-y-2" data-starting-phases>
          <legend className="text-sm font-medium">{t("projects.phases")}</legend>
          <p className="text-xs text-muted-foreground">{t("projects.phasesHint")}</p>
          <ol className="space-y-2">
            {phases.map((name, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-5 shrink-0 text-end text-sm tabular-nums text-muted-foreground">{i + 1}.</span>
                <Input
                  id={`${ids}-${i}`}
                  aria-label={t("projects.phaseName", { number: i + 1 })}
                  value={name}
                  maxLength={80}
                  onChange={(e) => setPhases((list) => list.map((p, j) => (j === i ? e.target.value : p)))}
                />
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t("projects.removePhase", { name: name || i + 1 })} onClick={() => setPhases((list) => list.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              </li>
            ))}
          </ol>
          <Button type="button" variant="outline" size="sm" onClick={() => setPhases((list) => [...list, ""])} disabled={phases.length >= 20}>
            <Plus />
            {t("projects.addPhase")}
          </Button>
        </fieldset>
      )}
    </FormDialog>
  );
}


/** Adds a phase at the end of the project's, or changes `phase`: its name and days. */
export function PhaseDialog({ projectId, phase, onClose }: { projectId: number; phase?: ProjectPhase; onClose: () => void }) {
  const t = useTranslations();
  const form = useForm<z.input<typeof phaseInput>, unknown, z.output<typeof phaseInput>>({
    resolver: zodResolver(phaseInput),
    defaultValues: phase ? { name: phase.name, startDate: phase.startDate, endDate: phase.endDate } : { name: "" },
  });
  const save = useApiMutation(
    (values: z.output<typeof phaseInput>) =>
      phase ? api(`/phases/${phase.id}`, { method: "PATCH", body: values }) : api(`/projects/${projectId}/phases`, { body: values }),
    { form, success: t("projects.phaseSaved"), onSuccess: onClose },
  );
  return (
    <FormDialog open onOpenChange={onClose} title={phase ? t("projects.editPhase") : t("projects.addPhase")} form={form} onSubmit={(v) => save.mutate(v)} pending={save.isPending}>
      <TextField name="name" label={t("projects.phase")} />
      <div className="grid gap-4 sm:grid-cols-2">
        <DateField name="startDate" label={t("projects.start")} optional />
        <DateField name="endDate" label={t("projects.phaseEnd")} optional />
      </div>
    </FormDialog>
  );
}
