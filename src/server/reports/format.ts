/** How figures read in a report: plain English, the same in the PDF and the workbook. */

const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Riyadh" });
const moment = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Riyadh" });

export const num = (n: number | null | undefined) => (n === null || n === undefined || Number.isNaN(n) ? "—" : number.format(n));
export const sar = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `SAR ${money.format(n)}`);
/** A share as a percentage; "—" when there is nothing to share. */
export const pct = (part: number, whole: number) => (whole > 0 ? `${number.format((part / whole) * 100)}%` : "—");
export const date = (value: string | Date | null | undefined) =>
  value ? day.format(typeof value === "string" && value.length === 10 ? new Date(`${value}T12:00:00Z`) : new Date(value)) : "—";
export const dateTime = (value: string | Date | null | undefined) => (value ? moment.format(new Date(value)) : "—");
/** Hours as hours, or days past two days. */
export const duration = (hours: number | null) =>
  hours === null ? "—" : hours < 48 ? `${number.format(hours)} h` : `${number.format(hours / 24)} days`;
/** An enum's value as words: in_progress → In progress. */
export const words = (value: string | null | undefined) => (value ? value.charAt(0).toUpperCase() + value.slice(1).replaceAll("_", " ") : "—");
export const average = (list: number[]) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : null);
/** Counts by a key, most first. */
export function countBy<T>(list: T[], key: (item: T) => string) {
  const counts = new Map<string, number>();
  for (const item of list) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]);
}
