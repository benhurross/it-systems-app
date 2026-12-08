"use client";

import { useLocale, useTranslations } from "next-intl";
import { useId, useState } from "react";
import { columnHelper, DataTable } from "@/components/data-table";
import { Person } from "@/components/person";
import { StatusBadge } from "@/components/status-badge";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useFormat } from "@/hooks/use-format";
import type { TeamTask } from "@/lib/api-types";
import { isoDate, workdaysIn } from "@/lib/dates";
import { formatWith } from "@/lib/format";
import { confirmedOn, doneOnTime, monthTally } from "@/lib/team";
import { ConfidentialMark, PriorityBadge } from "./task-bits";

const col = columnHelper<TeamTask>();
const ALL = "all";
const dateOf = (d: Date) => isoDate(d);
/** Working days from when a task was given to when it was done, both counted. */
const took = (t: TeamTask) => workdaysIn(isoDate(t.createdAt), isoDate(t.doneAt ?? confirmedOn(t))).length;

/** The month's tally under the board: "This month: 23 confirmed, 19 on time". */
export function MonthSummary({ tasks }: { tasks: TeamTask[] }) {
  const t = useTranslations("team");
  const format = useFormat();
  const tally = monthTally(tasks, isoDate().slice(0, 7), dateOf);
  return (
    <p className="text-sm text-muted-foreground" data-month-summary>
      {t("monthSummary", { confirmed: format.number(tally.confirmed), onTime: format.number(tally.onTime) })}
    </p>
  );
}

/**
 * Every confirmed task, newest first: who did it, when it was done and confirmed, how many working
 * days it took, and whether it was done by its due date; by month, and to a spreadsheet.
 */
export function CompletedTasks({ tasks, loading, manager, onOpen }: { tasks: TeamTask[]; loading: boolean; manager: boolean; onOpen: (id: number) => void }) {
  const t = useTranslations("team");
  const format = useFormat();
  const locale = useLocale();
  const ids = useId();
  const [month, setMonth] = useState(ALL);
  const done = tasks.filter((x) => x.status === "confirmed");
  const months = [...new Set(done.map((x) => isoDate(confirmedOn(x)).slice(0, 7)))].toSorted().toReversed();
  const shown = done.filter((x) => month === ALL || isoDate(confirmedOn(x)).startsWith(month));
  const monthName = (m: string) => formatWith(`${m}-01T00:00:00Z`, locale, { month: "long", year: "numeric", timeZone: "UTC" });

  const columns = [
    col.accessor("title", {
      header: t("taskTitle"),
      cell: (info) => (
        <button type="button" onClick={() => onOpen(info.row.original.id)} className="text-start font-medium break-words hover:text-primary">
          {info.getValue()}
          {info.row.original.confidential && (
            <span className="ms-2">
              <ConfidentialMark />
            </span>
          )}
        </button>
      ),
    }),
    ...(manager
      ? [col.accessor("assigneeName", { header: t("assignee"), cell: (info) => (info.getValue() ? <Person name={info.getValue()!} userId={info.row.original.assigneeId} /> : "—") })]
      : []),
    col.accessor((x) => [x.projectName, x.phaseName].filter(Boolean).join(" · "), {
      id: "project",
      header: t("projectCol"),
      cell: ({ row: { original: x } }) =>
        x.projectName ? (
          <span className="block max-w-56 break-words">
            {x.projectName}
            {x.phaseName && <span className="block text-xs text-muted-foreground">{x.phaseName}</span>}
          </span>
        ) : (
          "—"
        ),
    }),
    col.accessor("priority", { header: t("priority"), cell: (info) => <PriorityBadge priority={info.getValue()} /> }),
    col.accessor("dueDate", { header: t("dueDate"), cell: (info) => (info.getValue() ? format.date(info.getValue()!) : "—") }),
    col.accessor((x) => confirmedOn(x).getTime(), { id: "confirmedAt", header: t("confirmedOn"), cell: (info) => format.date(confirmedOn(info.row.original)) }),
    col.accessor((x) => took(x), { id: "took", header: t("took"), cell: (info) => t("workingDays", { count: info.getValue() }) }),
    col.accessor((x) => doneOnTime(x, dateOf), {
      id: "onTime",
      header: t("onTimeCol"),
      cell: (info) =>
        !info.row.original.dueDate ? (
          <span className="text-xs text-muted-foreground">{t("noDue")}</span>
        ) : info.getValue() ? (
          <StatusBadge tone="success">{t("onTime")}</StatusBadge>
        ) : (
          <StatusBadge tone="danger">{t("late")}</StatusBadge>
        ),
    }),
  ];

  return (
    <div className="space-y-3" data-completed>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor={`${ids}-month`}>{t("month")}</Label>
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger id={`${ids}-month`} className="w-48 max-w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t("allMonths")}</SelectItem>
              {months.map((m) => (
                <SelectItem key={m} value={m}>
                  {monthName(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="pb-2 text-sm text-muted-foreground">
          {t("completedCount", { count: shown.length, onTime: shown.filter((x) => doneOnTime(x, dateOf)).length })}
        </p>
      </div>
      <DataTable
        data={shown}
        columns={columns}
        loading={loading}
        initialSort={{ id: "confirmedAt", desc: true }}
        csv={{
          filename: `completed-tasks${month === ALL ? "" : `-${month}`}.csv`,
          columns: [
            { header: t("taskTitle"), value: (x) => x.title },
            ...(manager ? [{ header: t("assignee"), value: (x: TeamTask) => x.assigneeName ?? "" }] : []),
            { header: t("projectCol"), value: (x) => [x.projectName, x.phaseName].filter(Boolean).join(" · ") },
            { header: t("priority"), value: (x) => t(`priorities.${x.priority}`) },
            { header: t("dueDate"), value: (x) => x.dueDate ?? "" },
            { header: t("doneOn"), value: (x) => (x.doneAt ? isoDate(x.doneAt) : "") },
            { header: t("confirmedOn"), value: (x) => isoDate(confirmedOn(x)) },
            { header: t("took"), value: (x) => took(x) },
            { header: t("onTimeCol"), value: (x) => (!x.dueDate ? t("noDue") : doneOnTime(x, dateOf) ? t("onTime") : t("late")) },
          ],
        }}
      />
    </div>
  );
}
