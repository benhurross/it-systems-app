import writeXlsxFile, { type Row, type SheetData } from "write-excel-file/node";
import type { ReportDoc, Table } from "./types";

/** Sheet names: at most 31 characters, none of : \ / ? * [ ], and no two alike. */
function sheetName(title: string, taken: Set<string>) {
  const base = title.replace(/[:\\/?*[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, 28) || "Sheet";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${base.slice(0, 26)} ${n}`;
  taken.add(name.toLowerCase());
  return name;
}

const bold = (value: string) => ({ value, fontWeight: "bold" as const });

/**
 * A report as a workbook: a Summary sheet with what it covers and its figures, then a sheet for
 * each table, its heading row kept in sight. Numbers stay numbers, to sum and sort.
 */
export async function reportXlsx(doc: ReportDoc, meta: { organisation: string; period: string; generated: string }) {
  const taken = new Set<string>();
  const summary: Row[] = [[bold(doc.title)], [{ value: meta.organisation }], [{ value: meta.period }], [{ value: meta.generated }], []];
  const tables: Table[] = [];
  for (const block of doc.blocks) {
    if (block.kind === "stats") {
      if (block.title) summary.push([bold(block.title)]);
      for (const s of block.stats) summary.push([{ value: s.label }, s.value === null ? null : { value: s.value }, s.note ? { value: s.note } : null]);
      summary.push([]);
    } else if (block.kind === "note") {
      summary.push([{ value: block.text }], []);
    } else tables.push(block.table);
  }
  if (tables.length) {
    summary.push([bold("Tables")]);
    for (const t of tables) summary.push([{ value: t.title }, { value: t.rows.length, type: Number }]);
  }
  const sheets: { data: SheetData; sheet: string; columns?: { width: number }[]; stickyRowsCount?: number }[] = [
    { data: summary, sheet: sheetName("Summary", taken), columns: [{ width: 42 }, { width: 22 }, { width: 40 }] },
  ];
  for (const t of tables) {
    const rows: Row[] = [t.columns.map((c) => bold(c.label))];
    for (const r of t.rows) rows.push(r.map((v) => (v === null || v === "" ? null : { value: v, ...(typeof v === "number" ? { type: Number } : {}) })));
    if (t.note) rows.push([], [{ value: t.note }]);
    const widths = t.columns.map((c, i) =>
      Math.min(60, Math.max(c.label.length + 2, ...t.rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 2), c.numeric ? 10 : 14)),
    );
    sheets.push({ data: rows, sheet: sheetName(t.title, taken), columns: widths.map((width) => ({ width })), stickyRowsCount: 1 });
  }
  return writeXlsxFile(sheets).toBuffer();
}
