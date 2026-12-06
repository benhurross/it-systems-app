import { workdaysIn } from "./dates";
import type { ProjectStatus } from "./domain";

/** Past its due date and not finished. */
export function isProjectOverdue(project: { dueDate: string | null; status: ProjectStatus }, today: string) {
  return project.dueDate !== null && project.dueDate < today && project.status !== "completed";
}

/** Share of tasks done; a project with no tasks has made no progress. */
export function projectProgress(done: number, total: number) {
  return total ? done / total : 0;
}

/** The phases a new project starts with, by key; their names are written in the creator's language. */
export const STARTING_PHASES = ["planning", "procurement", "implementation", "testing", "handover"] as const;

/**
 * The project's working days (Friday and Saturday left out) shared out among its phases, one after
 * another, as evenly as whole days allow: each phase starts and ends on a working day. With no start
 * or due date, the phases have no dates yet.
 */
export function spreadPhases(start: string | null, due: string | null, count: number): { startDate: string | null; endDate: string | null }[] {
  if (!start || !due || due < start || count === 0) return Array.from({ length: count }, () => ({ startDate: null, endDate: null }));
  const days = workdaysIn(start, due);
  // A project of only a weekend, say: its days as they are.
  if (days.length === 0) return Array.from({ length: count }, () => ({ startDate: start, endDate: due }));
  return Array.from({ length: count }, (_, i) => {
    const from = Math.min(Math.floor((days.length * i) / count), days.length - 1);
    const to = Math.max(from, Math.floor((days.length * (i + 1)) / count) - 1);
    return { startDate: days[from], endDate: days[to] };
  });
}

/** Whether a task's days fall within its phase's (a side the phase leaves open is not checked). */
export function withinPhase(task: { startDate: string | null; dueDate: string | null }, phase: { startDate: string | null; endDate: string | null }) {
  const days = [task.startDate, task.dueDate].filter((d): d is string => !!d);
  return days.every((d) => (!phase.startDate || d >= phase.startDate) && (!phase.endDate || d <= phase.endDate));
}

/**
 * An evaluation's result: each scored area's score weighted, out of what full marks would be, as a
 * score out of 5 and a percentage; null until an area is scored.
 */
export function evaluationScore(criteria: { weight: number | null; score: number | null }[]) {
  const scored = criteria.filter((c) => c.score !== null);
  const weight = scored.reduce((n, c) => n + (c.weight ?? 1), 0);
  if (!weight) return null;
  const total = scored.reduce((n, c) => n + (c.weight ?? 1) * c.score!, 0);
  return { outOf5: Math.round((total / weight) * 10) / 10, percent: Math.round((total / (weight * 5)) * 100), scored: scored.length, areas: criteria.length };
}
