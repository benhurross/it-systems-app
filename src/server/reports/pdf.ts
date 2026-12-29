import { readFile } from "node:fs/promises";
import path from "node:path";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import type { Block, Cell, ReportDoc, Stat, Table } from "./types";

/** A4, portrait, in points. */
const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 40;
const WIDTH = PAGE.width - MARGIN * 2;
const FOOTER = 28;

const ink = rgb(0.13, 0.15, 0.2);
const muted = rgb(0.42, 0.45, 0.52);
const line = rgb(0.86, 0.88, 0.92);
const shade = rgb(0.95, 0.96, 0.98);
const brand = rgb(0.16, 0.31, 0.78);
const TONES = { good: rgb(0.08, 0.5, 0.27), bad: rgb(0.75, 0.15, 0.15), warn: rgb(0.7, 0.42, 0.02) };

const fonts = new Map<string, Promise<Buffer>>();
const fontBytes = (file: string) => {
  if (!fonts.has(file)) fonts.set(file, readFile(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "fonts", "id-card", file)));
  return fonts.get(file)!;
};

type Fonts = { regular: PDFFont; bold: PDFFont };

/**
 * A report as a PDF: a heading with what it covers and when it was made, then its figures in
 * cards and its tables, page after page, with the table's heading again at the top of each page.
 * Text the font cannot draw (Arabic, say) shows as "?": the workbook keeps it as it is.
 */
export async function reportPdf(doc: ReportDoc, meta: { organisation: string; period: string; generated: string }) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  pdf.setTitle(doc.title);
  pdf.setAuthor(meta.organisation);
  const f: Fonts = {
    regular: await pdf.embedFont(await fontBytes("LiberationSans-Regular.ttf"), { subset: true }),
    bold: await pdf.embedFont(await fontBytes("LiberationSans-Bold.ttf"), { subset: true }),
  };
  const drawable = new Set(f.regular.getCharacterSet());
  const clean = (text: string) =>
    [...text.replace(/[\r\n\t]+/g, " ")].map((c) => (drawable.has(c.codePointAt(0)!) ? c : "?")).join("");

  let page!: PDFPage;
  let y = 0;
  const newPage = () => {
    page = pdf.addPage([PAGE.width, PAGE.height]);
    y = PAGE.height - MARGIN;
  };
  const room = (needed: number) => {
    if (y - needed < MARGIN + FOOTER) newPage();
  };
  const text = (value: string, x: number, at: number, size: number, font = f.regular, color = ink) =>
    page.drawText(clean(value), { x, y: at, size, font, color });
  const fit = (value: string, width: number, size: number, font = f.regular) => {
    let s = clean(value);
    if (font.widthOfTextAtSize(s, size) <= width) return s;
    while (s.length > 1 && font.widthOfTextAtSize(`${s}…`, size) > width) s = s.slice(0, -1);
    return `${s.trimEnd()}…`;
  };
  /** Words over as many lines as they need, up to `max`; the last one cut short. */
  const wrap = (value: string, width: number, size: number, max: number, font = f.regular) => {
    const out: string[] = [];
    let current = "";
    for (const word of clean(value).split(" ")) {
      const next = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) <= width || !current) current = next;
      else {
        out.push(current);
        current = word;
      }
    }
    if (current) out.push(current);
    if (out.length <= max) return out.map((l) => fit(l, width, size, font));
    return [...out.slice(0, max - 1), fit(out.slice(max - 1).join(" "), width, size, font)];
  };

  // ------------------------------------------------------------ heading
  newPage();
  page.drawRectangle({ x: 0, y: PAGE.height - 6, width: PAGE.width, height: 6, color: brand });
  text(meta.organisation.toUpperCase(), MARGIN, y - 4, 8, f.bold, brand);
  y -= 30;
  for (const l of wrap(doc.title, WIDTH, 20, 2, f.bold)) {
    text(l, MARGIN, y, 20, f.bold);
    y -= 24;
  }
  text(meta.period, MARGIN, y, 10, f.regular, muted);
  y -= 14;
  text(meta.generated, MARGIN, y, 8, f.regular, muted);
  y -= 12;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE.width - MARGIN, y }, thickness: 0.75, color: line });
  y -= 18;

  // ------------------------------------------------------------ blocks
  /** A heading kept with what follows it: `keep` is the room that needs. */
  const heading = (title: string, keep = 40) => {
    room(keep);
    text(title, MARGIN, y, 11.5, f.bold);
    y -= 16;
  };

  const drawStats = (title: string | undefined, list: Stat[]) => {
    if (title) heading(title, 80);
    const perRow = 4;
    const gap = 8;
    const w = (WIDTH - gap * (perRow - 1)) / perRow;
    const h = 46;
    for (let i = 0; i < list.length; i += perRow) {
      room(h + gap);
      list.slice(i, i + perRow).forEach((s, j) => {
        const x = MARGIN + j * (w + gap);
        page.drawRectangle({ x, y: y - h, width: w, height: h, color: shade, borderColor: line, borderWidth: 0.5 });
        text(fit(s.label, w - 16, 7.5), x + 8, y - 13, 7.5, f.regular, muted);
        text(fit(String(s.value ?? "—"), w - 16, 14, f.bold), x + 8, y - 31, 14, f.bold, s.tone ? TONES[s.tone] : ink);
        if (s.note) text(fit(s.note, w - 16, 6.5), x + 8, y - 41, 6.5, f.regular, muted);
      });
      y -= h + gap;
    }
    y -= 14;
  };

  const drawTable = (t: Table) => {
    heading(t.title, 90);
    if (t.rows.length === 0) {
      text(t.empty ?? "Nothing in this period.", MARGIN, y, 9, f.regular, muted);
      y -= 22;
      return;
    }
    const size = 8;
    const pad = 4;
    const total = t.columns.reduce((sum, c) => sum + (c.weight ?? (c.numeric ? 1 : 2)), 0);
    const widths = t.columns.map((c) => (WIDTH * (c.weight ?? (c.numeric ? 1 : 2))) / total);
    const xs = widths.map((_, i) => MARGIN + widths.slice(0, i).reduce((a, b) => a + b, 0));
    const show = (v: Cell) => (v === null || v === undefined || v === "" ? "—" : String(v));

    const head = () => {
      const lines = t.columns.map((c, i) => wrap(c.label, widths[i] - pad * 2, size, 2, f.bold));
      const h = Math.max(...lines.map((l) => l.length)) * 10 + 6;
      room(h + 16);
      page.drawRectangle({ x: MARGIN, y: y - h, width: WIDTH, height: h, color: shade });
      lines.forEach((ls, i) =>
        ls.forEach((l, k) => {
          const x = t.columns[i].numeric ? xs[i] + widths[i] - pad - f.bold.widthOfTextAtSize(l, size) : xs[i] + pad;
          text(l, x, y - 10 - k * 10, size, f.bold, muted);
        }),
      );
      y -= h;
    };
    head();
    for (const row of t.rows) {
      const lines = t.columns.map((c, i) => (c.numeric ? [fit(show(row[i]), widths[i] - pad * 2, size)] : wrap(show(row[i]), widths[i] - pad * 2, size, 3)));
      const h = Math.max(...lines.map((l) => l.length)) * 10 + 6;
      if (y - h < MARGIN + FOOTER) {
        newPage();
        head();
      }
      lines.forEach((ls, i) =>
        ls.forEach((l, k) => {
          const x = t.columns[i].numeric ? xs[i] + widths[i] - pad - f.regular.widthOfTextAtSize(l, size) : xs[i] + pad;
          text(l, x, y - 10 - k * 10, size);
        }),
      );
      y -= h;
      page.drawLine({ start: { x: MARGIN, y }, end: { x: PAGE.width - MARGIN, y }, thickness: 0.4, color: line });
    }
    y -= 6;
    if (t.note) {
      for (const l of wrap(t.note, WIDTH, 7.5, 3)) {
        room(12);
        text(l, MARGIN, y - 4, 7.5, f.regular, muted);
        y -= 10;
      }
    }
    y -= 14;
  };

  const drawNote = (value: string) => {
    for (const l of wrap(value, WIDTH, 9, 8)) {
      room(14);
      text(l, MARGIN, y, 9, f.regular, muted);
      y -= 13;
    }
    y -= 8;
  };

  for (const block of doc.blocks as Block[]) {
    if (block.kind === "stats") drawStats(block.title, block.stats);
    else if (block.kind === "table") drawTable(block.table);
    else drawNote(block.text);
  }

  // ------------------------------------------------------------ footers
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    const label = `Page ${i + 1} of ${pages.length}`;
    p.drawText(clean(doc.title), { x: MARGIN, y: MARGIN - 10, size: 7, font: f.regular, color: muted });
    p.drawText(label, { x: PAGE.width - MARGIN - f.regular.widthOfTextAtSize(label, 7), y: MARGIN - 10, size: 7, font: f.regular, color: muted });
  });
  return pdf.save();
}
