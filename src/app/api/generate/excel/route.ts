// ─── /api/generate/excel — styled .xlsx via ExcelJS ───────────────────────────
// Recreates the two original templates as native Excel workbooks.

import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import {
  type MiningData,
  type ExpenseData,
  type SheetType,
  excavatorRowHours,
  miningTotals,
  expenseRunningTotals,
  expenseGrandTotal,
  fmt,
  fmtDate,
  num,
} from "@/lib/sheets/types";

export const runtime = "nodejs";

const HEADER_DARK = "FF214F69"; // slate/teal dark
const ROW_ALT = "FFDEEBF7"; // light blue
const HEADER_STEEL = "FF2E74B5"; // steel blue
const ROW_ALT_GRAY = "FFF2F2F2";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const type = body.type as SheetType;
    const wb = new ExcelJS.Workbook();
    wb.creator = "MineSheet";
    wb.created = new Date();

    let filename: string;
    if (type === "mining") filename = miningWorkbook(wb, body.data as MiningData);
    else if (type === "expense") filename = expenseWorkbook(wb, body.data as ExpenseData);
    else return NextResponse.json({ error: "Invalid type" }, { status: 400 });

    const buf = await wb.xlsx.writeBuffer();
    return new NextResponse(buf as ArrayBuffer, {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("excel generation failed", e);
    return NextResponse.json({ error: "Excel generation failed" }, { status: 500 });
  }
}

function styleHeader(row: ExcelJS.Row, fill: string) {
  row.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
    c.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 9, name: "Calibri" };
    c.alignment = { vertical: "middle", horizontal: "center", wrapText: true };
    c.border = borderAll();
  });
}

function borderAll(): Partial<ExcelJS.Borders> {
  const s = { style: "thin" as const, color: { argb: "FF73808A" } };
  return { top: s, left: s, bottom: s, right: s };
}

function fillDataRow(row: ExcelJS.Row, alt: boolean) {
  row.eachCell((c) => {
    if (alt) c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ROW_ALT } };
    c.alignment = { vertical: "middle", horizontal: "center" };
    c.border = borderAll();
    c.font = { size: 9.5, name: "Calibri" };
  });
  row.height = 22;
}

function miningWorkbook(wb: ExcelJS.Workbook, d: MiningData): string {
  const ws = wb.addWorksheet("Mining Sheet", {
    pageSetup: { orientation: "landscape", fitToPage: true },
  });
  const t = miningTotals(d);

  // Title
  ws.mergeCells("A1:I1");
  const title = ws.getCell("A1");
  title.value = "MINING DAILY WORKING SHEET - EXCAVATOR & LOCAL DUMPER";
  title.font = { bold: true, size: 14, color: { argb: HEADER_DARK }, name: "Calibri" };
  title.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 26;

  ws.mergeCells("A2:I2");
  const sub = ws.getCell("A2");
  sub.value = `Site: ${d.site}   |   Date: ${fmtDate(d.date)}   |   Shift: ${d.shift}`;
  sub.font = { bold: true, size: 10 };
  sub.alignment = { horizontal: "center" };

  // Section A
  ws.getCell("A4").value = "A) EXCAVATOR WORK - DX140 (208 Hours Monthly)";
  ws.getCell("A4").font = { bold: true, size: 10 };

  const headA = ws.addRow([
    "Machine No\nDX140",
    "Operator Name",
    "Start Time",
    "Close Time",
    "Total Hours",
    "Diesel Used (Ltr)",
    "Breakdown Hours",
    "Work Type\nLoading/Cutting",
    "Remarks",
  ]);
  styleHeader(headA, HEADER_DARK);
  headA.height = 30;

  d.excavators.slice(0, 10).forEach((r, i) => {
    const row = ws.addRow([
      "DX140",
      r.operatorName,
      r.startTime,
      r.closeTime,
      r.startTime && r.closeTime ? fmt(excavatorRowHours(r)) : "",
      r.dieselUsed,
      r.breakdownHours,
      r.workType,
      r.remarks,
    ]);
    fillDataRow(row, i % 2 === 1);
  });

  // Section B
  const secB = ws.addRow([]);
  secB.height = 8;
  const bLabel = ws.addRow(["B) LOCAL DUMPER / TRUCK WORK - Lattrite Material (40 Ton)"]);
  bLabel.getCell("A").font = { bold: true, size: 10 };

  const headB = ws.addRow([
    "S.No",
    "Dumper / Truck No",
    "Driver",
    "Trips",
    "Time In",
    "Time Out",
    "Tonnage",
    "Rent 2000/-",
    "Challan 350/-",
    "Total 2350/-",
  ]);
  styleHeader(headB, HEADER_DARK);
  headB.height = 30;

  d.dumpers.forEach((r, i) => {
    const rowNum = ws.rowCount + 1; // row that addRow() is about to create
    const row = ws.addRow([
      i + 1,
      r.truckNo,
      r.driver,
      r.trips,
      r.timeIn,
      r.timeOut,
      r.tonnage,
      r.rent,
      r.challan,
      "",
    ]);
    row.getCell("J").value = { formula: `H${rowNum}+I${rowNum}` };
    fillDataRow(row, i % 2 === 1);
  });

  // Totals
  ws.addRow([]);
  const tot = ws.addRow([
    `Total Excavator Hours: ${fmt(t.excavatorHours)}`,
    "",
    "",
    "",
    `Total Trips: ${fmt(t.dumperTrips)}`,
    "",
    `Diesel Total (Ltr): ${fmt(t.dieselTotal)}`,
    "",
    "",
  ]);
  tot.getCell("A").font = { bold: true, size: 9.5 };
  tot.getCell("E").font = { bold: true, size: 9.5 };
  tot.getCell("G").font = { bold: true, size: 9.5 };
  const tot2 = ws.addRow([
    `Total Rent: ${fmt(t.totalRent)}`,
    "",
    "",
    "",
    "",
    "",
    `Total Challan: ${fmt(t.totalChallan)}`,
    "",
    `GRAND TOTAL: ${fmt(t.grandTotal)}`,
  ]);
  tot2.getCell("A").font = { bold: true, size: 9.5 };
  tot2.getCell("G").font = { bold: true, size: 9.5 };
  tot2.getCell("I").font = { bold: true, size: 10, color: { argb: HEADER_DARK } };
  const tot3 = ws.addRow([
    `Total Tonnage: ${fmt(t.tonnageTotal)}`,
    "",
    "",
    "",
    "",
    `Breakdown Hours: ${fmt(t.breakdownTotal)}`,
  ]);
  tot3.getCell("A").font = { bold: true, size: 9.5 };
  tot3.getCell("F").font = { bold: true, size: 9.5 };

  ws.addRow([]);
  const sig = ws.addRow([
    `Fariq Awal: ${d.fariqAwal || "____________"}`,
    "",
    `Fariq Dom: ${d.fariqDom || "____________"}`,
    "",
    "",
    `Supervisor (Jabri): ${d.supervisor || "____________"}`,
    "",
    "",
    `Operator Sign: ${d.operatorSign || "____________"}`,
  ]);
  sig.font = { size: 9.5 };

  // Notes block (merged, wrapped)
  if (d.notes?.trim()) {
    ws.addRow([]);
    ws.getCell(`A${ws.rowCount + 1}`).value = "NOTES:";
    ws.getCell(`A${ws.rowCount}`).font = { bold: true, size: 9, color: { argb: "FF73808A" } };
    const notesRowNum = ws.rowCount + 1;
    const notesRow = ws.addRow([d.notes.trim()]);
    ws.mergeCells(`A${notesRowNum}:J${notesRowNum}`);
    const nc = notesRow.getCell("A");
    nc.alignment = { vertical: "top", horizontal: "left", wrapText: true };
    nc.font = { size: 9.5, italic: true, color: { argb: "FF3B4750" } };
    nc.border = borderAll();
    nc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFBFC" } };
    notesRow.height = 40;
  }

  // Stamp
  ws.addRow([]);
  const stampRow = ws.addRow([
    `Generated: ${new Date().toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · MineSheet`,
  ]);
  stampRow.font = { size: 8, italic: true, color: { argb: "FF73808A" } };

  // Column widths
  const widths = [14, 22, 12, 12, 12, 14, 14, 16, 26, 14];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  return `Mining-Sheet_${d.date}_${d.shift}.xlsx`;
}

function expenseWorkbook(wb: ExcelJS.Workbook, d: ExpenseData): string {
  const ws = wb.addWorksheet("Expense Sheet", {
    pageSetup: { orientation: "portrait", fitToPage: true },
  });
  const running = expenseRunningTotals(d.rows);

  ws.mergeCells("A1:F1");
  const title = ws.getCell("A1");
  title.value = "EXPENSE SHEET";
  title.font = { bold: true, size: 14, color: { argb: HEADER_STEEL }, name: "Calibri" };
  title.alignment = { horizontal: "center", vertical: "middle" };
  ws.getRow(1).height = 26;

  ws.getCell("A2").value = `Date: ${fmtDate(d.date)}`;
  ws.getCell("A2").font = { bold: true, size: 10 };

  const head = ws.addRow([
    "Date of Payment",
    "Methods of Payment",
    "Paid To",
    "Description",
    "Amount paid",
    "Sub Total",
  ]);
  styleHeader(head, HEADER_STEEL);
  head.height = 28;

  d.rows.slice(0, 25).forEach((r, i) => {
    const row = ws.addRow([
      r.date ? fmtDate(r.date) : "",
      r.method,
      r.paidTo,
      r.description,
      r.amount ? num(r.amount) : "",
      r.amount ? running[i] : "",
    ]);
    fillDataRow(row, i % 2 === 1);
    row.getCell("E").numFmt = "#,##0.00";
    row.getCell("F").numFmt = "#,##0.00";
  });

  ws.addRow([]);
  const gtRow = ws.addRow(["", "", "", "GRAND TOTAL:", expenseGrandTotal(d.rows), ""]);
  gtRow.getCell("D").font = { bold: true, size: 11 };
  const gtCell = gtRow.getCell("E");
  gtCell.font = { bold: true, size: 11, color: { argb: HEADER_STEEL } };
  gtCell.numFmt = "#,##0.00";
  gtCell.border = borderAll();
  gtCell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: ROW_ALT } };

  // Notes block (merged, wrapped)
  if (d.notes?.trim()) {
    ws.addRow([]);
    ws.getCell(`A${ws.rowCount + 1}`).value = "NOTES:";
    ws.getCell(`A${ws.rowCount}`).font = { bold: true, size: 9, color: { argb: "FF73808A" } };
    const notesRowNum = ws.rowCount + 1;
    const notesRow = ws.addRow([d.notes.trim()]);
    ws.mergeCells(`A${notesRowNum}:F${notesRowNum}`);
    const nc = notesRow.getCell("A");
    nc.alignment = { vertical: "top", horizontal: "left", wrapText: true };
    nc.font = { size: 9.5, italic: true, color: { argb: "FF3B4750" } };
    nc.border = borderAll();
    nc.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFAFBFC" } };
    notesRow.height = 40;
  }

  // Stamp
  ws.addRow([]);
  const stampRow = ws.addRow([
    `Generated: ${new Date().toLocaleString(undefined, { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })} · MineSheet`,
  ]);
  stampRow.font = { size: 8, italic: true, color: { argb: "FF73808A" } };

  const widths = [16, 20, 20, 40, 14, 14];
  widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));

  return `Expense-Sheet_${d.date}.xlsx`;
}
