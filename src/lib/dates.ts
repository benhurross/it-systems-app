import { dateFormatter, TIME_ZONE } from "./format";

const DAY_MS = 86_400_000;

/** The calendar date in Riyadh, as YYYY-MM-DD. */
export function isoDate(at: Date | string = new Date()): string {
  return dateFormatter("en-CA", { timeZone: TIME_ZONE }).format(new Date(at));
}

const utc = (iso: string) => Date.parse(`${iso}T00:00:00Z`);

export function addDays(iso: string, days: number): string {
  return new Date(utc(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

export const hoursBetween = (from: Date | string, to: Date | string) =>
  (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;

/** The weekend in Saudi Arabia: Friday and Saturday (getUTCDay 5 and 6). */
export const WEEKEND_DAYS: readonly number[] = [5, 6];

export const dayOfWeek = (iso: string) => new Date(utc(iso)).getUTCDay();
export const isWeekend = (iso: string) => WEEKEND_DAYS.includes(dayOfWeek(iso));

/** The working days from `from` to `to`, both included; none when `to` is earlier. */
export function workdaysIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) if (!isWeekend(day)) out.push(day);
  return out;
}

/** The first working day after `iso`. */
export function nextWorkday(iso: string): string {
  let day = addDays(iso, 1);
  while (isWeekend(day)) day = addDays(day, 1);
  return day;
}

/**
 * Working days from today to a due date: 0 when due today, 1 when due on the next working day
 * (Sunday, seen from Thursday); negative for the working days it is late.
 */
export function workdaysUntil(today: string, due: string): number {
  if (due === today) return 0;
  return due > today ? workdaysIn(addDays(today, 1), due).length : -workdaysIn(addDays(due, 1), today).length;
}
