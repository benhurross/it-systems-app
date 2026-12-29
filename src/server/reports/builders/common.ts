import { db } from "@/server/db";
import { lookups } from "@/server/db/schema";
import { isoDate } from "@/lib/dates";
import type { Range } from "../types";

/** Whether a moment falls on one of the range's days, in Riyadh. */
export const within = (at: Date | string | null | undefined, r: Range) => {
  if (!at) return false;
  const day = isoDate(at);
  return day >= r.from && day <= r.to;
};

/** Whether a calendar date (YYYY-MM-DD) is one of the range's days. */
export const onDays = (day: string | null | undefined, r: Range) => !!day && day >= r.from && day <= r.to;

/** The English name of each list's codes (locations, issue types...), the code itself when unknown. */
export async function labels() {
  const rows = await db.select({ list: lookups.list, code: lookups.code, label: lookups.labelEn }).from(lookups);
  const map = new Map(rows.map((r) => [`${r.list}:${r.code}`, r.label]));
  return (list: string, code: string | null | undefined) => (code ? (map.get(`${list}:${code}`) ?? code) : "—");
}

/** The range's last day, or today when the range runs past it: what "now" is in a report. */
export const asOf = (r: Range) => {
  const today = isoDate();
  return r.to < today ? r.to : today;
};
