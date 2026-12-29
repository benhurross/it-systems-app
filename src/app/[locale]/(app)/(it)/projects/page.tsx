"use client";

import { Person } from "@/components/person";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { EnumBadge } from "@/components/badges";
import { columnHelper, DataTable } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { TaskProgress } from "@/components/projects/progress-cell";
import { useCurrentUser } from "@/components/app-shell/current-user";
import { ProjectDialog } from "@/components/projects/project-dialogs";
import { HEALTH_TONE } from "@/components/projects/project-sections";
import { canEdit } from "@/lib/permissions";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { useApi } from "@/hooks/use-api";
import { useFormat } from "@/hooks/use-format";
import { Link } from "@/i18n/navigation";
import type { Project } from "@/lib/api-types";
import { isoDate } from "@/lib/dates";
import { PROJECT_HEALTH, PROJECT_PRIORITIES, PROJECT_STATUSES, PROJECT_TYPES } from "@/lib/domain";
import { isProjectOverdue, projectProgress } from "@/lib/projects";

const col = columnHelper<Project>();

export default function ProjectsPage() {
  const t = useTranslations();
  const format = useFormat();
  const [adding, setAdding] = useState(false);
  const { data = [], isLoading } = useApi<Project[]>("/projects");
  const today = isoDate();

  const me = useCurrentUser();
  const columns = [
    col.accessor("name", {
      header: t("projects.name"),
      cell: (info) => (
        <Link href={`/projects/${info.row.original.id}`} className="font-medium hover:text-primary">
          {info.getValue()}
        </Link>
      ),
    }),
    col.accessor("type", {
      header: t("projects.type"),
      filterFn: "arrHas",
      // An evaluation's score beside it, once areas are scored.
      cell: (info) => (
        <span className="whitespace-nowrap">
          {t(`projects.types.${info.getValue()}`)}
          {info.row.original.evaluation && <span className="text-muted-foreground tabular-nums"> · {info.row.original.evaluation.percent}%</span>}
        </span>
      ),
    }),
    col.accessor("health", {
      header: t("projects.healthLabel"),
      filterFn: "arrHas",
      sortFn: (a, b) => PROJECT_HEALTH.indexOf(a.original.health) - PROJECT_HEALTH.indexOf(b.original.health),
      cell: (info) => <StatusBadge tone={HEALTH_TONE[info.getValue()]}>{t(`projects.health.${info.getValue()}`)}</StatusBadge>,
    }),
    col.accessor("priority", {
      header: t("projects.priority"),
      filterFn: "arrHas",
      sortFn: (a, b) => PROJECT_PRIORITIES.indexOf(a.original.priority) - PROJECT_PRIORITIES.indexOf(b.original.priority),
      cell: (info) => t(`projects.priorities.${info.getValue()}`),
    }),
    col.accessor("ownerName", {
      header: t("projects.owner"),
      cell: (info) => (info.getValue() ? <Person name={info.getValue()} userId={info.row.original.ownerId} /> : "—"),
    }),
    col.accessor("status", {
      header: t("projects.status"),
      filterFn: "arrHas",
      cell: (info) => <EnumBadge kind="projectStatus" value={info.getValue()} />,
    }),
    col.accessor("dueDate", {
      header: t("projects.due"),
      cell: (info) =>
        info.getValue() ? (
          <span className="flex flex-wrap items-center gap-2">
            {format.date(info.getValue()!)}
            {isProjectOverdue(info.row.original, today) && <StatusBadge tone="danger">{t("projects.overdue")}</StatusBadge>}
          </span>
        ) : (
          "—"
        ),
    }),
    col.accessor((p) => projectProgress(p.doneCount, p.taskCount), {
      id: "progress",
      header: t("projects.progress"),
      cell: (info) => <TaskProgress done={info.row.original.doneCount} total={info.row.original.taskCount} />,
    }),
  ];

  return (
    <>
      <PageHeader
        title={t("projects.title")}
        description={t("projects.intro")}
        actions={
          // Only an Admin starts a project; the server holds to it too.
          canEdit(me.role, "manager") && (
            <Button onClick={() => setAdding(true)}>
              <Plus />
              {t("projects.new")}
            </Button>
          )
        }
      />
      <DataTable
        data={data}
        columns={columns}
        loading={isLoading}
        rowHref={(p) => `/projects/${p.id}`}
        facets={[
          { column: "type", label: t("projects.type"), options: PROJECT_TYPES.map((v) => ({ value: v, label: t(`projects.types.${v}`) })) },
          { column: "health", label: t("projects.healthLabel"), options: PROJECT_HEALTH.map((v) => ({ value: v, label: t(`projects.health.${v}`) })) },
          { column: "priority", label: t("projects.priority"), options: PROJECT_PRIORITIES.map((v) => ({ value: v, label: t(`projects.priorities.${v}`) })) },
          {
            column: "status",
            label: t("projects.status"),
            options: PROJECT_STATUSES.map((s) => ({ value: s, label: t(`enums.projectStatus.${s}`) })),
          },
        ]}
      />
      {adding && <ProjectDialog onClose={() => setAdding(false)} />}
    </>
  );
}
