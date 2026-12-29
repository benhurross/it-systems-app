/** What a report is made of, whatever it is drawn as: a PDF to read, or a workbook to work with. */

/** The days a report covers, both included, as YYYY-MM-DD. */
export type Range = { from: string; to: string };

export type Cell = string | number | null;

export type Stat = { label: string; value: Cell; note?: string; tone?: "good" | "bad" | "warn" };

export type Column = { label: string; /** Numbers line up on the right. */ numeric?: boolean; /** Its share of the width, against the others'. */ weight?: number };

export type Table = { title: string; columns: Column[]; rows: Cell[][]; note?: string; /** Said when there are no rows. */ empty?: string };

export type Block = { kind: "stats"; title?: string; stats: Stat[] } | { kind: "table"; table: Table } | { kind: "note"; text: string };

export type ReportDoc = { title: string; blocks: Block[] };

export const stats = (title: string | undefined, list: Stat[]): Block => ({ kind: "stats", title, stats: list });
export const table = (t: Table): Block => ({ kind: "table", table: t });
export const note = (text: string): Block => ({ kind: "note", text });
