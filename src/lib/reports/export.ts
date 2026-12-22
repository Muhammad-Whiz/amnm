// ─── AM&M report exporters — PDF (pdf-lib) / XLSX (ExcelJS) / DOCX (docx) ────
// Brand: navy #12314E headers, champagne gold #C9A227 accents. A4, page numbers.
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import ExcelJS from "exceljs";
import {
  AlignmentType, Document, Footer, HeadingLevel, PageNumber,
  Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";
import type { Section } from "./queries";

const NAVY = rgb(0x12 / 255, 0x31 / 255, 0x4e / 255);
const GOLD = rgb(0xc9 / 255, 0xa2 / 255, 0x27 / 255);
const GREY = rgb(0.42, 0.47, 0.53);
const LIGHT = rgb(0.95, 0.96, 0.97);

export interface ReportDoc {
  title: string;
  subtitle: string;
  meta: Record<string, string | undefined>;
  sections: Section[];
}

/**
 * PDF standard fonts use WinAnsi — map pretty Unicode to safe equivalents
 * before any drawText (prevents `WinAnsi cannot encode` crashes).
 */
function pdfSafe(s: string): string {
  return s
    .replace(/[\u2212\u2013]/g, "-")
    .replace(/[\u2014]/g, " - ")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u00A0\u2007\u202F]/g, " ")
    .replace(/\u2026/g, "...")
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, "?");
}

function sanitizeDoc(doc: ReportDoc): ReportDoc {
  const meta: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(doc.meta)) meta[k] = v === undefined ? undefined : pdfSafe(v);
  return {
    title: pdfSafe(doc.title),
    subtitle: pdfSafe(doc.subtitle),
    meta,
    sections: doc.sections.map((s) => ({
      ...s,
      heading: s.heading ? pdfSafe(s.heading) : undefined,
      note: s.note ? pdfSafe(s.note) : undefined,
      columns: s.columns.map((c) => ({ ...c, label: pdfSafe(c.label) })),
      rows: s.rows.map((r) => {
        const out: Record<string, string | number> = {};
        for (const [k, v] of Object.entries(r)) out[k] = typeof v === "string" ? pdfSafe(v) : v;
        return out;
      }),
      totalsRow: s.totalsRow
        ? Object.fromEntries(Object.entries(s.totalsRow).map(([k, v]) => [k, typeof v === "string" ? pdfSafe(v) : v]))
        : undefined,
    })),
  };
}

// ─── PDF ──────────────────────────────────────────────────────────────────────
export async function exportReportPdf(doc: ReportDoc): Promise<Uint8Array> {
  doc = sanitizeDoc(doc);
  const pdf = await PDFDocument.create();
  let font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 44;
  let page = pdf.addPage([W, H]);
  let y = 0;
  let pageNo = 1;

  const header = (first: boolean) => {
    if (first) {
      page.drawRectangle({ x: 0, y: H - 92, width: W, height: 92, color: NAVY });
      page.drawText("ABDULLAH MINE & MINERALS", { x: M, y: H - 40, size: 17, font: bold, color: rgb(1, 1, 1) });
      page.drawText("AM&M — Operations & Financial Management", { x: M, y: H - 58, size: 8.5, font, color: rgb(0.75, 0.8, 0.86) });
      page.drawRectangle({ x: M, y: H - 72, width: 64, height: 3, color: GOLD });
      page.drawText(doc.title, { x: M, y: H - 118, size: 15, font: bold, color: NAVY });
      page.drawText(doc.subtitle, { x: M, y: H - 136, size: 10, font, color: GREY });
      y = H - 156;
    } else {
      page.drawText(`${doc.title} — continued`, { x: M, y: H - 40, size: 9, font: bold, color: GREY });
      y = H - 56;
    }
    const metaLine = Object.entries(doc.meta).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("   ·   ");
    if (metaLine) {
      page.drawText(metaLine.slice(0, 120), { x: M, y: y - 2, size: 8.5, font, color: GREY });
      y -= 18;
    }
  };

  const newPage = () => {
    page = pdf.addPage([W, H]);
    pageNo += 1;
    header(false);
  };

  const ensure = (need: number) => {
    if (y - need < M + 34) newPage();
  };

  header(true);

  for (const section of doc.sections) {
    if (section.heading) {
      ensure(34);
      page.drawText(section.heading, { x: M, y: y - 12, size: 11.5, font: bold, color: NAVY });
      y -= 22;
    }
    if (section.note) {
      ensure(20);
      page.drawText(section.note.slice(0, 110), { x: M, y: y - 10, size: 8, font, color: GREY });
      y -= 18;
    }
    if (section.rows.length === 0) {
      ensure(24);
      page.drawText("No records in this period.", { x: M, y: y - 10, size: 9.5, font, color: GREY });
      y -= 24;
      continue;
    }

    const cols = section.columns;
    const tableW = W - M * 2;
    // Weighted column widths from content (no clipped columns — brief Part 15)
    const weights = cols.map((c) => {
      const headW = c.label.length;
      const bodyW = Math.max(
        ...section.rows.map((r) => String(r[c.key] ?? "").length),
        section.totalsRow ? String(section.totalsRow[c.key] ?? "").length : 0,
        4
      );
      return Math.max(headW, bodyW, 4) ** 0.82; // dampen extremes
    });
    const wSum = weights.reduce((s, w) => s + w, 0);
    const colWs = weights.map((w) => (w / wSum) * tableW);
    const rightCols = new Set(cols.filter((c) => c.align === "right").map((c) => c.key));
    const cellH = 17;
    // Font size that fits the narrowest column (WinAnsi ~0.5em per char)
    const minColW = Math.min(...colWs);
    const bodyFont = Math.max(6.4, Math.min(8, (minColW - 10) / 4.6));

    const drawHead = () => {
      ensure(cellH + 6);
      page.drawRectangle({ x: M, y: y - cellH, width: tableW, height: cellH, color: NAVY });
      let x = M;
      cols.forEach((c, i) => {
        const w = colWs[i];
        const size = Math.min(7.6, (w - 8) / 4.6);
        const tx = rightCols.has(c.key) ? x + w - 5 : x + 5;
        page.drawText(c.label, { x: tx, y: y - cellH + 5, size, font: bold, color: rgb(1, 1, 1), maxWidth: w - 9 });
        x += w;
      });
      y -= cellH;
    };
    drawHead();

    section.rows.forEach((row, ri) => {
      if (y - cellH < M + 30) {
        newPage();
        drawHead();
      }
      if (ri % 2 === 1) {
        page.drawRectangle({ x: M, y: y - cellH, width: tableW, height: cellH, color: LIGHT });
      }
      let x = M;
      cols.forEach((c, i) => {
        const w = colWs[i];
        const v = String(row[c.key] ?? "");
        const tx = rightCols.has(c.key) ? x + w - 5 : x + 5;
        page.drawText(v, { x: tx, y: y - cellH + 5, size: bodyFont, font, color: rgb(0.12, 0.16, 0.2), maxWidth: w - 9 });
        x += w;
      });
      y -= cellH;
    });

    if (section.totalsRow) {
      if (y - cellH < M + 30) { newPage(); drawHead(); }
      page.drawRectangle({ x: M, y: y - cellH, width: tableW, height: cellH, color: rgb(0.92, 0.85, 0.62) });
      let x = M;
      cols.forEach((c, i) => {
        const w = colWs[i];
        const v = String(section.totalsRow?.[c.key] ?? "");
        const tx = rightCols.has(c.key) ? x + w - 5 : x + 5;
        page.drawText(v, { x: tx, y: y - cellH + 5, size: bodyFont, font: bold, color: NAVY, maxWidth: w - 9 });
        x += w;
      });
      y -= cellH;
    }
    y -= 18;
  }

  // Footer with page numbers on every page
  const pages = pdf.getPages();
  pages.forEach((p, i) => {
    p.drawText(`Generated from AM&M records · ${new Date().toISOString().slice(0, 10)} · Page ${i + 1} of ${pages.length}`, {
      x: M, y: 24, size: 7.5, font, color: GREY,
    });
    p.drawRectangle({ x: M, y: 40, width: W - M * 2, height: 0.7, color: rgb(0.85, 0.87, 0.9) });
  });
  void pageNo; void y; void font; // font reused for footers

  return pdf.save();
}

// ─── XLSX ─────────────────────────────────────────────────────────────────────
export async function exportReportXlsx(doc: ReportDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "AM&M — Abdullah Mine & Minerals";

  const cover = wb.addWorksheet("Report");
  cover.mergeCells("A1:F1");
  cover.getCell("A1").value = "ABDULLAH MINE & MINERALS (AM&M)";
  cover.getCell("A1").font = { bold: true, size: 15, color: { argb: "FFFFFFFF" } };
  cover.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12314E" } };
  cover.getCell("A1").alignment = { vertical: "middle", horizontal: "left" };
  cover.getRow(1).height = 30;
  cover.mergeCells("A2:F2");
  cover.getCell("A2").value = `${doc.title} — ${doc.subtitle}`;
  cover.getCell("A2").font = { size: 11, color: { argb: "FF12314E" } };
  const metaLine = Object.entries(doc.meta).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("  ·  ");
  cover.mergeCells("A3:F3");
  cover.getCell("A3").value = metaLine || "Generated from recorded AM&M data";
  cover.getCell("A3").font = { size: 9, color: { argb: "FF6B7683" } };
  cover.getColumn(1).width = 26;
  for (let i = 2; i <= 9; i++) cover.getColumn(i).width = 15;

  let first = true;
  for (const section of doc.sections) {
    const name = (section.heading ?? "Data").slice(0, 28).replace(/[\\*?:/[\]]/g, "");
    const ws = first ? cover : wb.addWorksheet(name || "Data");
    first = false;
    let r = 5;
    if (section.heading) {
      ws.getCell(`A${r}`).value = section.heading;
      ws.getCell(`A${r}`).font = { bold: true, size: 12, color: { argb: "FF12314E" } };
      r += 2;
    }
    if (section.rows.length === 0) {
      ws.getCell(`A${r}`).value = "No records in this period.";
      r += 2;
      continue;
    }
    const headerRow = ws.getRow(r);
    headerRow.values = section.columns.map((c) => c.label);
    headerRow.eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12314E" } };
      cell.alignment = { vertical: "middle" };
    });
    headerRow.height = 20;
    ws.views = [{ state: "frozen", ySplit: r }];
    r++;

    const numericKeys = new Set(
      section.columns.filter((c) => section.rows.every((row) => typeof row[c.key] === "number")).map((c) => c.key)
    );
    section.rows.forEach((row, i) => {
      const rr = ws.getRow(r);
      rr.values = section.columns.map((c) => (row[c.key] ?? "") as string | number);
      rr.eachCell((cell, cn) => {
        if (i % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F4F6" } };
        if (numericKeys.has(section.columns[cn - 1]?.key ?? "")) cell.numFmt = "#,##0.00";
      });
      r++;
    });
    if (section.totalsRow) {
      const tr = ws.getRow(r);
      tr.values = section.columns.map((c) => (section.totalsRow?.[c.key] ?? "") as string | number);
      tr.eachCell((cell, cn) => {
        cell.font = { bold: true, color: { argb: "FF12314E" } };
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC9A227" } };
        if (numericKeys.has(section.columns[cn - 1]?.key ?? "")) cell.numFmt = "#,##0.00";
      });
      r += 2;
    }
    if (section.note) {
      ws.getCell(`A${r}`).value = section.note;
      ws.getCell(`A${r}`).font = { size: 8.5, italic: true, color: { argb: "FF6B7683" } };
    }
    if (section.rows.length) {
      ws.autoFilter = { from: { row: 5 + (section.heading ? 2 : 0), column: 1 }, to: { row: r - 1, column: section.columns.length } };
    }
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

// ─── DOCX ─────────────────────────────────────────────────────────────────────
export async function exportReportDocx(doc: ReportDoc): Promise<Buffer> {
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({ text: "ABDULLAH MINE & MINERALS", heading: HeadingLevel.HEADING_1, spacing: { after: 60 } }),
    new Paragraph({
      children: [new TextRun({ text: "AM&M — Operations & Financial Management", size: 16, color: "6B7683" })],
      spacing: { after: 120 },
    }),
    new Paragraph({ text: doc.title, heading: HeadingLevel.HEADING_2, spacing: { after: 40 } }),
    new Paragraph({
      children: [new TextRun({ text: doc.subtitle, size: 18, color: "6B7683" })],
      spacing: { after: 80 },
    })
  );
  const metaLine = Object.entries(doc.meta).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join("   ·   ");
  if (metaLine) {
    children.push(new Paragraph({ children: [new TextRun({ text: metaLine, size: 16, color: "6B7683" })], spacing: { after: 160 } }));
  }

  for (const section of doc.sections) {
    if (section.heading) {
      children.push(new Paragraph({ text: section.heading, heading: HeadingLevel.HEADING_3, spacing: { before: 160, after: 80 } }));
    }
    if (section.rows.length === 0) {
      children.push(new Paragraph({ children: [new TextRun({ text: "No records in this period.", color: "6B7683" })] }));
      continue;
    }
    const header = new TableRow({
      tableHeader: true,
      children: section.columns.map(
        (c) =>
          new TableCell({
            shading: { fill: "12314E" },
            children: [new Paragraph({ children: [new TextRun({ text: c.label, bold: true, color: "FFFFFF", size: 17 })] })],
          })
      ),
    });
    const bodyRows = section.rows.map(
      (row, i) =>
        new TableRow({
          children: section.columns.map(
            (c) =>
              new TableCell({
                shading: i % 2 === 1 ? { fill: "F2F4F6" } : undefined,
                children: [new Paragraph({ children: [new TextRun({ text: String(row[c.key] ?? ""), size: 17 })] })],
              })
          ),
        })
    );
    const rows = [header, ...bodyRows];
    if (section.totalsRow) {
      rows.push(
        new TableRow({
          children: section.columns.map(
            (c) =>
              new TableCell({
                shading: { fill: "C9A227" },
                children: [new Paragraph({ children: [new TextRun({ text: String(section.totalsRow?.[c.key] ?? ""), bold: true, size: 17, color: "12314E" })] })],
              })
          ),
        })
      );
    }
    children.push(new Table({ rows, width: { size: 100, type: WidthType.PERCENTAGE } }));
    if (section.note) {
      children.push(new Paragraph({ children: [new TextRun({ text: section.note, italics: true, size: 15, color: "6B7683" })], spacing: { before: 60 } }));
    }
  }

  const document = new Document({
    styles: { default: { heading1: { run: { color: "12314E", bold: true } }, heading2: { run: { color: "12314E", bold: true } }, heading3: { run: { color: "12314E", bold: true } } } },
    sections: [{
      properties: {},
      children,
      footers: {
        default: new Footer({
          children: [
            new Paragraph({
              alignment: AlignmentType.CENTER,
              children: [
                new TextRun({ text: "Generated from AM&M records · ", size: 14, color: "6B7683" }),
                new TextRun({ children: [PageNumber.CURRENT], size: 14, color: "6B7683" }),
                new TextRun({ text: " / ", size: 14, color: "6B7683" }),
                new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 14, color: "6B7683" }),
              ],
            }),
          ],
        }),
      },
    }],
  });

  return Packer.toBuffer(document);
}
