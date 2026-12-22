import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, requirePermission } from "@/lib/api-auth";
import { sheetTotals } from "@/lib/ops";
import { formatHours } from "@/lib/money";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import ExcelJS from "exceljs";
import {
  AlignmentType, Document, Footer, PageNumber, Packer, Paragraph,
  Table, TableCell, TableRow, TextRun, WidthType,
} from "docx";

export const dynamic = "force-dynamic";

const NAVY = rgb(0x12 / 255, 0x31 / 255, 0x4e / 255);
const GOLD = rgb(0xc9 / 255, 0xa2 / 255, 0x27 / 255);
const GREY = rgb(0.42, 0.47, 0.53);
const LIGHT = rgb(0.95, 0.96, 0.97);
const WHITE = rgb(1, 1, 1);

// POST { sheetId, format: pdf|xlsx|docx } — reproduce the MINING DAILY WORKING
// SHEET from the actual saved record (brief Part 15).
export async function POST(req: NextRequest) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const sheetId = String(body.sheetId ?? "");
  const format = ["pdf", "xlsx", "docx"].includes(String(body.format)) ? String(body.format) : "pdf";

  const sheet = await db.dailySheet.findUnique({
    where: { id: sheetId },
    include: {
      excavatorLogs: true,
      dumperLogs: true,
      site: { select: { name: true } },
      enteredBy: { select: { fullName: true } },
    },
  });
  if (!sheet || sheet.orgId !== user.orgId || sheet.deletedAt) return fail("Not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(sheet.siteId)) return fail("Not found", 404);

  const totals = sheetTotals(sheet);
  const title = `MINING DAILY WORKING SHEET — ${sheet.shift === "NIGHT" ? "NIGHT" : "DAY"} SHIFT`;
  const subtitle = `${sheet.site.name} · ${sheet.date}`;
  const company = "ABDULLAH MINE & MINERALS (AM&M)";

  if (format === "pdf") {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const W = 841.89, H = 595.28, M = 40; // A4 landscape
    const page = pdf.addPage([W, H]);
    let y = H;

    page.drawRectangle({ x: 0, y: H - 74, width: W, height: 74, color: NAVY });
    page.drawText(company, { x: M, y: H - 34, size: 15, font: bold, color: WHITE });
    page.drawText("Mining Daily Working Sheet — Excavator & Local Dumper", { x: M, y: H - 52, size: 8.5, font, color: rgb(0.75, 0.8, 0.86) });
    page.drawRectangle({ x: M, y: H - 62, width: 56, height: 3, color: GOLD });
    page.drawText(title, { x: M, y: H - 96, size: 13, font: bold, color: NAVY });
    page.drawText(subtitle, { x: M, y: H - 112, size: 10, font, color: GREY });
    page.drawText(`Status: ${sheet.status}${sheet.approvedAt ? " · approved" : ""}`, { x: W - M - 130, y: H - 96, size: 9, font, color: GREY });
    y = H - 130;

    const sectionHeader = (label: string) => {
      page.drawRectangle({ x: M, y: y - 16, width: W - M * 2, height: 16, color: rgb(0.88, 0.9, 0.93) });
      page.drawText(label, { x: M + 6, y: y - 12, size: 8.5, font: bold, color: NAVY });
      y -= 20;
    };

    const table = (cols: { label: string; w: number; right?: boolean }[], rows: string[][], totals?: string[]) => {
      const totalW = cols.reduce((s, c) => s + c.w, 0);
      const scale = (W - M * 2) / totalW;
      const drawRow = (cells: string[], opts: { head?: boolean; total?: boolean } = {}) => {
        const h = 15;
        if (opts.head) page.drawRectangle({ x: M, y: y - h, width: W - M * 2, height: h, color: NAVY });
        else if (opts.total) page.drawRectangle({ x: M, y: y - h, width: W - M * 2, height: h, color: rgb(0.92, 0.85, 0.62) });
        let x = M;
        cells.forEach((c, i) => {
          const w = cols[i].w * scale;
          if (!opts.head) page.drawText(String(c).slice(0, 60), {
            x: cols[i].right ? x + w - 6 - Math.min(font.widthOfTextAtSize(String(c), 7.5), w - 10) : x + 5,
            y: y - h + 4.5, size: 7.5, font: opts.total || opts.head ? bold : font,
            color: opts.head ? WHITE : opts.total ? NAVY : rgb(0.12, 0.16, 0.2),
          });
          x += w;
        });
        y -= h;
      };
      drawRow(cols.map((c) => c.label), { head: true });
      rows.forEach((r, i) => {
        if (i % 2 === 1) page.drawRectangle({ x: M, y: y - 15, width: W - M * 2, height: 15, color: LIGHT });
        drawRow(r);
      });
      if (totals) drawRow(totals, { total: true });
    };

    sectionHeader("SECTION A — EXCAVATOR WORK");
    table(
      [
        { label: "Machine", w: 70 }, { label: "Operator", w: 90 }, { label: "Start", w: 45 },
        { label: "Close", w: 45 }, { label: "Total Hrs", w: 50, right: true }, { label: "Diesel L", w: 48, right: true },
        { label: "Breakdown", w: 55, right: true }, { label: "Work", w: 55 }, { label: "Remarks", w: 140 },
      ],
      sheet.excavatorLogs.map((e) => [
        e.machineCode, e.operatorName, e.startTime, e.closeTime,
        formatHours(e.totalMinutes), String(e.dieselLtr), formatHours(e.breakdownMinutes), e.workType, e.remarks,
      ]),
      [
        "TOTAL", "", "", "", formatHours(totals.excavatorMinutes), String(totals.dieselLtr),
        formatHours(totals.breakdownMinutes), "", "",
      ]
    );
    y -= 14;

    sectionHeader("SECTION B — LOCAL DUMPER / TRUCK WORK (40-TON LATTRITE)");
    const rp = (p: number) => (p / 100).toLocaleString("en-PK");
    table(
      [
        { label: "Truck No", w: 70 }, { label: "Driver", w: 100 }, { label: "Trips", w: 42, right: true },
        { label: "Time In", w: 48 }, { label: "Time Out", w: 52 }, { label: "Tonnage", w: 55, right: true },
        { label: "Rent PKR", w: 62, right: true }, { label: "Challan PKR", w: 62, right: true }, { label: "Total PKR", w: 66, right: true },
      ],
      sheet.dumperLogs.map((d) => [
        d.truckNumber, d.driverName, String(d.trips), d.timeIn, d.timeOut,
        String(d.tonnageTons), rp(d.rentTotalPaisa), rp(d.challanTotalPaisa), rp(d.grandTotalPaisa),
      ]),
      ["TOTAL", "", String(totals.trips), "", "", String(totals.tonnageTons), rp(totals.rentPaisa), rp(totals.challanPaisa), rp(totals.grandPaisa)]
    );

    // Signatures
    const sigY = Math.max(y - 46, 70);
    page.drawText("Fariq Awal: ________________", { x: M, y: sigY, size: 8.5, font, color: GREY });
    page.drawText("Fariq Dom: ________________", { x: M + 180, y: sigY, size: 8.5, font, color: GREY });
    page.drawText("Supervisor (Jabri): ________________", { x: M + 360, y: sigY, size: 8.5, font, color: GREY });
    page.drawText(`Operator: ${sheet.operatorSign || "________________"}`, { x: M + 560, y: sigY, size: 8.5, font, color: GREY });
    if (sheet.notes) {
      page.drawText(`Notes: ${sheet.notes.slice(0, 140)}`, { x: M, y: sigY - 14, size: 7.5, font, color: GREY });
    }
    page.drawText(`Generated from AM&M records · ${new Date().toISOString().slice(0, 10)}`, { x: M, y: 24, size: 7, font, color: GREY });

    const bytes = await pdf.save();
    return file(bytes, `AM&M_Mining-Sheet_${sheet.date}_${sheet.shift}.pdf`, "application/pdf");
  }

  if (format === "xlsx") {
    const wb = new ExcelJS.Workbook();
    wb.creator = company;
    const ws = wb.addWorksheet(`Sheet ${sheet.date} ${sheet.shift}`, {
      pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1 },
    });
    ws.mergeCells("A1:I1");
    ws.getCell("A1").value = company;
    ws.getCell("A1").font = { bold: true, size: 14, color: { argb: "FFFFFFFF" } };
    ws.getCell("A1").fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12314E" } };
    ws.getRow(1).height = 26;
    ws.mergeCells("A2:I2");
    ws.getCell("A2").value = `${title} — ${subtitle}`;
    ws.getCell("A2").font = { bold: true, size: 11, color: { argb: "FF12314E" } };

    let r = 4;
    ws.getCell(`A${r}`).value = "SECTION A — EXCAVATOR WORK";
    ws.getCell(`A${r}`).font = { bold: true, size: 10, color: { argb: "FF12314E" } };
    r++;
    const headA = ["Machine", "Operator", "Start", "Close", "Total Hrs", "Diesel (L)", "Breakdown", "Work", "Remarks"];
    const hrA = ws.getRow(r); hrA.values = headA;
    hrA.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9.5 }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12314E" } }; });
    ws.views = [{ state: "frozen", ySplit: r }];
    r++;
    sheet.excavatorLogs.forEach((e, i) => {
      const row = ws.getRow(r);
      row.values = [e.machineCode, e.operatorName, e.startTime, e.closeTime, formatHours(e.totalMinutes), e.dieselLtr, formatHours(e.breakdownMinutes), e.workType, e.remarks];
      if (i % 2 === 1) row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F4F6" } }; });
      r++;
    });
    const tA = ws.getRow(r);
    tA.values = ["TOTAL", "", "", "", formatHours(totals.excavatorMinutes), totals.dieselLtr, formatHours(totals.breakdownMinutes), "", ""];
    tA.eachCell((c) => { c.font = { bold: true, color: { argb: "FF12314E" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC9A227" } }; });
    r += 2;

    ws.getCell(`A${r}`).value = "SECTION B — LOCAL DUMPER / TRUCK WORK (40-TON LATTRITE)";
    ws.getCell(`A${r}`).font = { bold: true, size: 10, color: { argb: "FF12314E" } };
    r++;
    const headB = ["Truck No", "Driver", "Trips", "Time In", "Time Out", "Tonnage (t)", "Rent (PKR)", "Challan (PKR)", "Total (PKR)"];
    const hrB = ws.getRow(r); hrB.values = headB;
    hrB.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9.5 }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF12314E" } } });
    r++;
    const firstDataRow = r;
    sheet.dumperLogs.forEach((d, i) => {
      const row = ws.getRow(r);
      row.values = [d.truckNumber, d.driverName, d.trips, d.timeIn, d.timeOut, d.tonnageTons, d.rentTotalPaisa / 100, d.challanTotalPaisa / 100, d.grandTotalPaisa / 100];
      row.getCell(7).numFmt = "#,##0";
      row.getCell(8).numFmt = "#,##0";
      row.getCell(9).numFmt = "#,##0";
      if (i % 2 === 1) row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F4F6" } }; });
      r++;
    });
    const tB = ws.getRow(r);
    tB.values = ["TOTAL", "", totals.trips, "", "", totals.tonnageTons, totals.rentPaisa / 100, totals.challanPaisa / 100, totals.grandPaisa / 100];
    tB.eachCell((c) => { c.font = { bold: true, color: { argb: "FF12314E" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFC9A227" } } });
    r += 2;

    ws.getCell(`A${r}`).value = `Signatures — Fariq Awal: ${sheet.fariqAwal || "____"}    Fariq Dom: ${sheet.fariqDom || "____"}    Supervisor (Jabri): ${sheet.supervisor || "____"}    Operator: ${sheet.operatorSign || "____"}`;
    ws.getCell(`A${r}`).font = { size: 9, color: { argb: "FF6B7683" } };

    const widths = [12, 16, 8, 9, 10, 10, 11, 12, 13, 12];
    widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
    if (sheet.dumperLogs.length) {
      ws.autoFilter = { from: { row: firstDataRow - 1, column: 1 }, to: { row: firstDataRow - 1 + sheet.dumperLogs.length, column: 9 } };
    }

    const out = await wb.xlsx.writeBuffer();
    return file(new Uint8Array(out), `AM&M_Mining-Sheet_${sheet.date}_${sheet.shift}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  }

  // docx
  const cell = (text: string, opts: { head?: boolean; total?: boolean } = {}) =>
    new TableCell({
      shading: opts.head ? { fill: "12314E" } : opts.total ? { fill: "C9A227" } : undefined,
      children: [new Paragraph({
        alignment: AlignmentType.LEFT,
        children: [new TextRun({ text, bold: opts.head || opts.total, size: 15, color: opts.head ? "FFFFFF" : opts.total ? "12314E" : "1A2430" })],
      })],
    });

  const mkTable = (head: string[], rows: string[][], total?: string[]) =>
    new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [
        new TableRow({ tableHeader: true, children: head.map((h) => cell(h, { head: true })) }),
        ...rows.map((r) => new TableRow({ children: r.map((v) => cell(v)) })),
        ...(total ? [new TableRow({ children: total.map((v) => cell(v, { total: true })) })] : []),
      ],
    });

  const doc = new Document({
    styles: { default: { heading1: { run: { color: "12314E", bold: true } }, heading2: { run: { color: "12314E", bold: true } } } },
    sections: [{
      properties: { page: { size: { orientation: "landscape" } } },
      children: [
        new Paragraph({ text: company, heading: "Heading1" as never, spacing: { after: 40 } }),
        new Paragraph({ children: [new TextRun({ text: `${title} — ${subtitle}`, bold: true, size: 22, color: "12314E" })], spacing: { after: 160 } }),
        new Paragraph({ children: [new TextRun({ text: "SECTION A — EXCAVATOR WORK", bold: true })], spacing: { before: 120, after: 80 } }),
        mkTable(
          ["Machine", "Operator", "Start", "Close", "Total Hrs", "Diesel (L)", "Breakdown", "Work", "Remarks"],
          sheet.excavatorLogs.map((e) => [e.machineCode, e.operatorName, e.startTime, e.closeTime, formatHours(e.totalMinutes), String(e.dieselLtr), formatHours(e.breakdownMinutes), e.workType, e.remarks]),
          ["TOTAL", "", "", "", formatHours(totals.excavatorMinutes), String(totals.dieselLtr), formatHours(totals.breakdownMinutes), "", ""]
        ),
        new Paragraph({ children: [new TextRun({ text: "SECTION B — LOCAL DUMPER / TRUCK WORK (40-TON LATTRITE)", bold: true })], spacing: { before: 200, after: 80 } }),
        mkTable(
          ["Truck No", "Driver", "Trips", "Time In", "Time Out", "Tonnage", "Rent", "Challan", "Total"],
          sheet.dumperLogs.map((d) => [d.truckNumber, d.driverName, String(d.trips), d.timeIn, d.timeOut, String(d.tonnageTons), String(d.rentTotalPaisa / 100), String(d.challanTotalPaisa / 100), String(d.grandTotalPaisa / 100)]),
          ["TOTAL", "", String(totals.trips), "", "", String(totals.tonnageTons), String(totals.rentPaisa / 100), String(totals.challanPaisa / 100), String(totals.grandPaisa / 100)]
        ),
        new Paragraph({
          spacing: { before: 240 },
          children: [new TextRun({ text: `Fariq Awal: ${sheet.fariqAwal || "________"}    Fariq Dom: ${sheet.fariqDom || "________"}    Supervisor (Jabri): ${sheet.supervisor || "________"}    Operator: ${sheet.operatorSign || "________"}`, size: 17, color: "6B7683" })],
        }),
      ],
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({ text: `Generated from AM&M records · ${new Date().toISOString().slice(0, 10)} · Page `, size: 14, color: "6B7683" }),
              new TextRun({ children: [PageNumber.CURRENT], size: 14, color: "6B7683" }),
            ],
          })],
        }),
      },
    }],
  });

  const buf = await Packer.toBuffer(doc);
  return file(new Uint8Array(buf), `AM&M_Mining-Sheet_${sheet.date}_${sheet.shift}.docx`, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
}

function file(bytes: Uint8Array, filename: string, mime: string) {
  return new Response(bytes as unknown as BodyInit, {
    headers: { "Content-Type": mime, "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store" },
  });
}
