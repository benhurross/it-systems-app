"use client";

import { useReadOnly } from "@/components/read-only";
import { PersonAvatar } from "@/components/person";
import { CalendarClock, ChevronsLeftRight, ChevronsRightLeft, FolderKanban, Lock, MessageSquare, MoreHorizontal, Plus, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useFormat } from "@/hooks/use-format";
import type { TeamTask } from "@/lib/api-types";
import { isoDate } from "@/lib/dates";
import { formatWith } from "@/lib/format";
import { isOverdue, memberMayMove, TASK_STATUSES, type TaskStatus } from "@/lib/team";
import { cn } from "@/lib/utils";
import { PriorityBadge, useRequesterLabel } from "./task-bits";

/**
 * The tasks as a Kanban board: To do, In progress, Done (to review), Confirmed, each column in its
 * own soft colour. A card is dragged to another column, or moved with its menu from the keyboard;
 * the server says what each person may move. Four columns side by side where there is room; two
 * by two, or one under another, on a narrower screen or with larger text: the page never scrolls
 * sideways.
 */
export function TaskBoard({
  tasks,
  member = false,
  onOpen,
  onMove,
  onAdd,
  older = 0,
  onShowOlder,
}: {
  tasks: TeamTask[];
  /** Confirmed more than a week ago, so not on the board: how many, and the way to them. */
  older?: number;
  onShowOlder?: () => void;
  /** The member's own board: they move among To do, In progress and Done. */
  member?: boolean;
  onOpen: (id: number) => void;
  onMove: (task: TeamTask, to: TaskStatus) => void;
  /** The manager's: a new task, from the To do column. */
  onAdd?: () => void;
}) {
  const t = useTranslations("team");
  const [over, setOver] = useState<TaskStatus | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  const readOnly = useReadOnly();
  const mayMove = (task: TeamTask, to: TaskStatus) => !readOnly && (member ? memberMayMove(task.status, to) : task.status !== to);
  const label = (s: TaskStatus) => t(`${member ? "memberStatuses" : "statuses"}.${s}`);
  const folded = useFolded(member ? "member" : "manager");
  // Folded columns are slim where the four stand side by side; the others share the room.
  const widths = { "--board-columns": TASK_STATUSES.map((s) => (folded.has(s) ? "3.25rem" : "minmax(0,1fr)")).join(" ") } as CSSProperties;

  return (
    <div className="@container" data-task-board>
      <div className="grid grid-cols-1 items-start gap-4 @2xl:grid-cols-2 @4xl:grid-cols-(--board-columns)" style={widths}>
        {TASK_STATUSES.map((status) => {
          const column = tasks.filter((x) => x.status === status);
          const dragged = tasks.find((x) => x.id === dragging);
          const accepts = !!dragged && mayMove(dragged, status);
          const look = COLUMN[status];
          if (folded.has(status)) {
            return (
              <section key={status} aria-label={label(status)} data-column={status} data-folded className={cn("min-w-0 rounded-3xl p-1.5", look.column)}>
                <button
                  type="button"
                  onClick={() => folded.toggle(status)}
                  aria-expanded={false}
                  aria-label={t("unfold", { name: label(status), count: column.length })}
                  title={t("unfold", { name: label(status), count: column.length })}
                  className="flex w-full items-center gap-2 rounded-2xl px-2 py-2 text-sm font-semibold hover:bg-background/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none @4xl:flex-col @4xl:py-3"
                >
                  <ChevronsLeftRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className={cn("size-2 shrink-0 rounded-full", look.dot)} aria-hidden />
                  <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs tabular-nums text-muted-foreground shadow-xs" aria-hidden>
                    {column.length}
                  </span>
                  <span className="min-w-0 break-words @4xl:[writing-mode:vertical-rl]" aria-hidden>
                    {label(status)}
                  </span>
                </button>
              </section>
            );
          }
          return (
            <section
              key={status}
              aria-label={label(status)}
              data-column={status}
              onDragOver={(e) => {
                if (!accepts) return;
                e.preventDefault();
                setOver(status);
              }}
              onDragLeave={(e) => {
                // Only when leaving the column, not moving between its cards.
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === status ? null : o));
              }}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                if (dragged && accepts) onMove(dragged, status);
                setDragging(null);
              }}
              className={cn(
                "flex min-h-72 min-w-0 flex-col gap-3 rounded-3xl p-3 transition-[box-shadow,background-color] duration-150",
                look.column,
                dragging !== null && accepts && "ring-2 ring-dashed ring-foreground/15",
                over === status && "ring-2 ring-primary ring-offset-2 ring-offset-background",
              )}
            >
              <header className="flex items-center gap-2 px-1.5 pt-1">
                <span className={cn("size-2 shrink-0 rounded-full", look.dot)} aria-hidden />
                <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{label(status)}</h2>
                <span className="rounded-full bg-background/80 px-2 py-0.5 text-xs font-semibold tabular-nums text-muted-foreground shadow-xs">{column.length}</span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7 rounded-full text-muted-foreground hover:bg-background/70"
                  onClick={() => folded.toggle(status)}
                  aria-expanded
                  aria-label={t("fold", { name: label(status) })}
                  title={t("fold", { name: label(status) })}
                >
                  <ChevronsRightLeft className="size-4" />
                </Button>
                {status === "todo" && onAdd && (
                  <Button variant="ghost" size="icon" className="size-7 rounded-full hover:bg-background/70" onClick={onAdd} aria-label={t("addHere")} title={t("addHere")}>
                    <Plus className="size-4" />
                  </Button>
                )}
              </header>
              {column.length === 0 && !(status === "confirmed" && older > 0) && (
                <p className={cn("rounded-2xl border-2 border-dashed px-3 py-8 text-center text-xs text-muted-foreground", look.empty)}>{t("empty")}</p>
              )}
              {column.map((task) => (
                <TaskCard
                  key={task.id}
                  task={task}
                  member={member}
                  moves={TASK_STATUSES.filter((s) => mayMove(task, s))}
                  label={label}
                  dragging={dragging === task.id}
                  onOpen={() => onOpen(task.id)}
                  onMove={(to) => onMove(task, to)}
                  onDragStart={() => setDragging(task.id)}
                  onDragEnd={() => {
                    setDragging(null);
                    setOver(null);
                  }}
                />
              ))}
              {status === "confirmed" && older > 0 && (
                <p className="rounded-2xl bg-background/60 px-3 py-2.5 text-center text-xs text-muted-foreground" data-older-confirmed>
                  {t("olderConfirmed", { count: older })}
                  {onShowOlder && (
                    <>
                      {" "}
                      <button type="button" onClick={onShowOlder} className="font-medium text-primary hover:underline">
                        {t("viewCompleted")}
                      </button>
                    </>
                  )}
                </p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/** The columns folded to a slim bar, remembered in this browser for the manager's board and the member's. */
function useFolded(board: string) {
  const key = `team-board-folded:${board}`;
  const [folded, setFolded] = useState<Set<TaskStatus>>(new Set());
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? "[]") as TaskStatus[];
      // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from this browser after the first render
      if (saved.length) setFolded(new Set(saved.filter((s) => TASK_STATUSES.includes(s))));
    } catch {
      // Nothing kept, or storage closed: all columns open.
    }
  }, [key]);
  return {
    has: (s: TaskStatus) => folded.has(s),
    toggle: (s: TaskStatus) =>
      setFolded((now) => {
        const next = new Set(now);
        if (!next.delete(s)) next.add(s);
        try {
          localStorage.setItem(key, JSON.stringify([...next]));
        } catch {
          // Kept for this visit only.
        }
        return next;
      }),
  };
}

/** Each column's soft colour, its dot, and its empty space; darker in dark mode. */
const COLUMN: Record<TaskStatus, { column: string; dot: string; empty: string }> = {
  todo: { column: "bg-pink-100 dark:bg-pink-950/50", dot: "bg-pink-500", empty: "border-pink-300/60 dark:border-pink-800/60" },
  in_progress: { column: "bg-orange-100 dark:bg-orange-950/50", dot: "bg-orange-500", empty: "border-orange-300/60 dark:border-orange-800/60" },
  done: { column: "bg-cyan-100 dark:bg-cyan-950/50", dot: "bg-cyan-500", empty: "border-cyan-300/60 dark:border-cyan-800/60" },
  confirmed: { column: "bg-violet-100 dark:bg-violet-950/50", dot: "bg-violet-500", empty: "border-violet-300/60 dark:border-violet-800/60" },
};

function TaskCard({
  task,
  member,
  moves,
  label,
  dragging,
  onOpen,
  onMove,
  onDragStart,
  onDragEnd,
}: {
  task: TeamTask;
  member: boolean;
  moves: TaskStatus[];
  label: (s: TaskStatus) => string;
  dragging: boolean;
  onOpen: () => void;
  onMove: (to: TaskStatus) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}) {
  const t = useTranslations("team");
  const format = useFormat();
  const locale = useLocale();
  const requester = useRequesterLabel();
  const late = isOverdue(task, isoDate());
  const finished = task.status === "confirmed";
  return (
    <article
      draggable={moves.length > 0}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(task.id));
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      data-task={task.id}
      className={cn(
        "group relative min-w-0 rounded-2xl bg-white p-4 shadow-sm dark:bg-zinc-900 ring-1 ring-black/5 transition-[transform,box-shadow,opacity] duration-150 dark:ring-white/10",
        moves.length > 0 && "cursor-grab active:cursor-grabbing",
        "hover:-translate-y-0.5 hover:shadow-md focus-within:shadow-md",
        dragging && "rotate-1 opacity-60",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={task.priority} />
          {task.confidential && (
            <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2 py-0.5 text-xs font-medium text-danger" title={t("confidentialHint")}>
              <Lock className="size-3" aria-hidden />
              {t("confidential")}
            </span>
          )}
        </div>
        {moves.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                // Above the card's own button, which covers the card.
                className="relative z-10 -me-2 -mt-2 size-8 shrink-0 rounded-full text-muted-foreground opacity-70 group-hover:opacity-100"
                aria-label={t("actions.moveTask", { title: task.title })}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="max-w-64 truncate">{task.title}</DropdownMenuLabel>
              {moves.map((s) => (
                <DropdownMenuItem key={s} onSelect={() => onMove(s)}>
                  {t("actions.move", { status: label(s) })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      <h3 className="mt-2.5 text-[0.95rem] font-semibold leading-snug">
        {/* The whole card opens it: the title's button stretches over it. */}
        <button type="button" onClick={onOpen} className="text-start after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring">
          {task.title}
        </button>
      </h3>
      {task.projectName && (
        <p className="mt-1.5 flex min-w-0 items-center gap-1 text-xs font-medium text-primary" data-task-project>
          <FolderKanban className="size-3 shrink-0" aria-hidden />
          <span className="truncate">{[task.projectName, task.phaseName].filter(Boolean).join(" · ")}</span>
        </p>
      )}
      {task.description && <p className="mt-1 line-clamp-2 text-sm text-muted-foreground" dir="auto">{task.description}</p>}
      <p className="mt-1 text-xs text-muted-foreground">{t("from", { name: requester(task) })}</p>

      <div className="mt-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{t("progress")}</span>
          <span className="font-medium tabular-nums">{task.progress}%</span>
        </div>
        <div
          role="progressbar"
          aria-label={t("progressDone", { value: task.progress })}
          aria-valuenow={task.progress}
          aria-valuemin={0}
          aria-valuemax={100}
          className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
        >
          <div className={cn("h-full rounded-full transition-[width] duration-300", finished ? "bg-violet-500" : "bg-teal-600")} style={{ width: `${task.progress}%` }} />
        </div>
      </div>

      <footer className="mt-3.5 flex items-center justify-between gap-2">
        {!member && task.assigneeName ? (
          <span title={task.assigneeName} className="rounded-full ring-2 ring-card">
            <PersonAvatar name={task.assigneeName} userId={task.assigneeId} size="md" />
            <span className="sr-only">{task.assigneeName}</span>
          </span>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {task.shared > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5" title={t("sharedCount", { count: task.shared - 1 })}>
              <Users className="size-3" aria-hidden />
              <span className="tabular-nums">{task.shared}</span>
              <span className="sr-only">{t("sharedCount", { count: task.shared - 1 })}</span>
            </span>
          )}
          {task.updates > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5" title={t("updatesCount", { count: task.updates })}>
              <MessageSquare className="size-3" aria-hidden />
              <span className="tabular-nums">{task.updates}</span>
              <span className="sr-only">{t("updatesCount", { count: task.updates })}</span>
            </span>
          )}
          {task.dueDate && (
            <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5", late && "border-danger/40 bg-danger-soft font-medium text-danger")}>
              <CalendarClock className="size-3" aria-hidden />
              {late ? `${t("overdue")} · ` : ""}
              <span title={format.date(task.dueDate)}>{formatWith(`${task.dueDate}T00:00:00Z`, locale, { day: "numeric", month: "short", timeZone: "UTC" })}</span>
            </span>
          )}
        </div>
      </footer>
    </article>
  );
}
