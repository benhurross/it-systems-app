"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { CheckCheck, Kanban } from "lucide-react";
import { Suspense, useState } from "react";
import { PageHeader } from "@/components/page-header";
import { MyPlan } from "@/components/team/planning";
import { CompletedTasks, MonthSummary } from "@/components/team/completed-tasks";
import { TaskBoard } from "@/components/team/task-board";
import { TaskSheet } from "@/components/team/task-sheet";
import { useMoveTask } from "@/components/team/team-tasks";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useApi } from "@/hooks/use-api";
import type { TeamTask } from "@/lib/api-types";
import { onBoard } from "@/lib/team";

/** Everyone in IT: the tasks given to them, to move along and update. */
export default function MyWorkPage() {
  return (
    <Suspense>
      <MyWork />
    </Suspense>
  );
}

function MyWork() {
  const t = useTranslations("team.myWork");
  const params = useSearchParams();
  const { data: tasks, isLoading } = useApi<TeamTask[]>("/team/tasks");
  const [open, setOpen] = useState<number | null>(Number(params.get("task")) || null);
  const move = useMoveTask();
  const tt = useTranslations("team");
  const [view, setView] = useState<"board" | "completed">("board");
  const [now] = useState(() => new Date());
  const current = (tasks ?? []).filter((x) => onBoard(x, now));
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <section className="mb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{t("tasks")}</h2>
          <ToggleGroup type="single" variant="outline" size="sm" value={view} onValueChange={(v) => v && setView(v as typeof view)} aria-label={tt("view")}>
            <ToggleGroupItem value="board">
              <Kanban />
              {tt("board")}
            </ToggleGroupItem>
            <ToggleGroupItem value="completed">
              <CheckCheck />
              {tt("completed")}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        {isLoading || !tasks ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <>
            {tasks.length === 0 && <p className="text-sm text-muted-foreground">{t("empty")}</p>}
            {view === "board" ? (
              <>
                <MonthSummary tasks={tasks} />
                {/* The board, with its four columns, even before any task is given. */}
                <TaskBoard
                  tasks={current}
                  member
                  older={tasks.length - current.length}
                  onShowOlder={() => setView("completed")}
                  onOpen={setOpen}
                  onMove={(task, to) => move.mutate({ task, to })}
                />
              </>
            ) : (
              <CompletedTasks tasks={tasks} loading={isLoading} manager={false} onOpen={setOpen} />
            )}
          </>
        )}
      </section>
      <MyPlan />
      {open && <TaskSheet id={open} onClose={() => setOpen(null)} />}
    </>
  );
}
