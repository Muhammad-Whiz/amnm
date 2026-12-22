// ─── Client-side PDF generation (pdf-lib) ─────────────────────────────────────
// Recreates the two original templates:
//   • Mining Daily Working Sheet — A4 landscape, dark-slate header band
//   • Expense Sheet — A4 portrait, steel-blue header band
"use client";

import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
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
} from "./types";

// Template palette (matches the original documents)
const HEADER_DARK = rgb(0.129, 0.318, 0.412); // #214F69 — slate/teal dark
const ROW_ALT = rgb(0.871, 0.922, 0.969); // #DEEBF7 — light blue
const HEADER_STEEL = rgb(0.18, 0.455, 0.71); // #2E74B5 — steel blue
const ROW_ALT_GRAY = rgb(0.949, 0.949, 0.949); // #F2F2F2
const INK = rgb(0.23, 0.28, 0.32);
const MUTED = rgb(0.55, 0.6, 0.64);
const BORDER = rgb(0.45, 0.51, 0.55);
const WHITE = rgb(1, 1, 1);

const nowStamp = () =>
  safe(
    `Generated: ${new Date().toLocaleString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`
  );

const A4_L = { w: 841.89, h: 595.28 };
const A4_P = { w: 595.28, h: 841.89 };

/** Make text WinAnsi-encodable (pdf-lib standard fonts). */
function safe(t: string): string {
  return (t ?? "")
    .replace(/[\u0100-\uFFFF]/g, "")
    .replace(/[\r\n]+/g, " ");
}

interface Ctx {
  doc: PDFDocument;
  font: PDFFont;
  bold: PDFFont;
}

function drawCellText(
  page: PDFPage,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  font: PDFFont,
  size: number,
  color = INK,
  align: "left" | "center" = "center",
  pad = 3
) {
  const raw = safe((text ?? "").toString());
  const maxW = w - pad * 2;

  // Split explicit newlines first, then width-wrap each line (measurements
  // must never receive "\n" — WinAnsi cannot encode it).
  let lines: string[] = [];
  for (const part of raw.split("\n")) {
    if (font.widthOfTextAtSize(part, size) > maxW && part.includes(" ")) {
      const words = part.split(" ");
      let cur = "";
      for (const wd of words) {
        const t = cur ? cur + " " + wd : wd;
        if (font.widthOfTextAtSize(t, size) > maxW && cur) {
          lines.push(cur);
          cur = wd;
        } else cur = t;
      }
      if (cur) lines.push(cur);
    } else {
      lines.push(part);
    }
  }
  if (lines.length > 3) lines = [...lines.slice(0, 2), lines.slice(2).join(" ")];

  const lineH = size + 1.5;
  const startY = y + h / 2 + ((lines.length - 1) * lineH) / 2 - size * 0.36;
  lines.forEach((ln, i) => {
    const tw = font.widthOfTextAtSize(ln, size);
    const tx = align === "center" ? x + (w - tw) / 2 : x + pad;
    page.drawText(ln, { x: tx, y: startY - i * lineH, size, font, color });
  });
}

function cell(
  page: PDFPage,
  x: number,
  y: number,
  w: number,
  h: number,
  fill?: ReturnType<typeof rgb>
) {
  if (fill) page.drawRectangle({ x, y, width: w, height: h, color: fill });
  page.drawRectangle({
    x,
    y,
    width: w,
    height: h,
    borderColor: BORDER,
    borderWidth: 0.6,
  });
}

// ─── Mining sheet (landscape) ─────────────────────────────────────────────────

export async function buildMiningPdf(d: MiningData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ctx: Ctx = { doc, font, bold };
  const page = doc.addPage([A4_L.w, A4_L.h]);
  const t = miningTotals(d);

  const M = 24;
  const W = A4_L.w - M * 2;

  // Title
  page.drawText(safe("MINING DAILY WORKING SHEET - EXCAVATOR & LOCAL DUMPER"), {
    x: M,
    y: A4_L.h - 36,
    size: 14,
    font: bold,
    color: HEADER_DARK,
    maxWidth: W,
  });
  const sub = safe(`Site: ${d.site || "-"}   |   Date: ${fmtDate(d.date)}   |   Shift: ${d.shift}`);
  const subW = bold.widthOfTextAtSize(sub, 10);
  page.drawText(sub, {
    x: (A4_L.w - subW) / 2,
    y: A4_L.h - 52,
    size: 10,
    font: bold,
    color: INK,
  });
  const stampW = font.widthOfTextAtSize(nowStamp(), 7.5);
  page.drawText(nowStamp(), {
    x: A4_L.w - M - stampW,
    y: A4_L.h - 36,
    size: 7.5,
    font,
    color: MUTED,
  });

  // ── Section A ──
  let y = A4_L.h - 80;
  page.drawText(safe("A) EXCAVATOR WORK - DX140 (208 Hours Monthly)"), {
    x: M,
    y,
    size: 10,
    font: bold,
    color: INK,
  });
  y -= 14;

  const colsA = [
    { label: "Machine No\nDX140", w: 62, key: "machine" },
    { label: "Operator Name", w: 104, key: "operatorName" },
    { label: "Start Time", w: 60, key: "startTime" },
    { label: "Close Time", w: 60, key: "closeTime" },
    { label: "Total Hours", w: 60, key: "hours" },
    { label: "Diesel Used\n(Ltr)", w: 64, key: "dieselUsed" },
    { label: "Breakdown\nHours", w: 66, key: "breakdownHours" },
    { label: "Work Type\nLoading/Cutting", w: 96, key: "workType" },
    { label: "Remarks", w: W - 532, key: "remarks" },
  ];
  const headHA = 34;
  const rowHA = 26;
  const rowsA = d.excavators.slice(0, 6);

  let x = M;
  for (const c of colsA) {
    cell(page, x, y, c.w, headHA, HEADER_DARK);
    drawCellText(page, c.label, x, y, c.w, headHA, bold, 7, WHITE);
    x += c.w;
  }
  y -= rowHA;

  rowsA.forEach((r, i) => {
    const fill = i % 2 === 1 ? ROW_ALT : undefined;
    const hours = excavatorRowHours(r);
    const values = [
      "DX140",
      r.operatorName,
      r.startTime,
      r.closeTime,
      r.startTime && r.closeTime ? fmt(hours) : "",
      r.dieselUsed,
      r.breakdownHours,
      r.workType,
      r.remarks,
    ];
    x = M;
    values.forEach((v, vi) => {
      const c = colsA[vi];
      cell(page, x, y, c.w, rowHA, fill);
      drawCellText(page, v, x, y, c.w, rowHA, font, 7.5);
      x += c.w;
    });
    y -= rowHA;
  });

  // ── Section B ──
  y -= 22;
  page.drawText(safe("B) LOCAL DUMPER / TRUCK WORK - Lattrite Material (40 Ton)"), {
    x: M,
    y,
    size: 10,
    font: bold,
    color: INK,
  });
  y -= 14;

  const colsB = [
    { label: "S.No", w: 40, key: "sno" },
    { label: "Dumper / Truck No", w: 100, key: "truckNo" },
    { label: "Driver", w: 100, key: "driver" },
    { label: "Trips", w: 44, key: "trips" },
    { label: "Time In", w: 62, key: "timeIn" },
    { label: "Time Out", w: 62, key: "timeOut" },
    { label: "Tonnage", w: 62, key: "tonnage" },
    { label: "Rent\n2000/-", w: 64, key: "rent" },
    { label: "Challan\n350/-", w: 64, key: "challan" },
    { label: "Total\n2350/-", w: W - 602, key: "total" },
  ];
  const headHB = 32;
  const rowHB = 24;

  x = M;
  for (const c of colsB) {
    cell(page, x, y, c.w, headHB, HEADER_DARK);
    drawCellText(page, c.label, x, y, c.w, headHB, bold, 7, WHITE);
    x += c.w;
  }
  y -= rowHB;

  d.dumpers.forEach((r, i) => {
    const fill = i % 2 === 1 ? ROW_ALT : undefined;
    const values = [
      String(i + 1),
      r.truckNo,
      r.driver,
      r.trips,
      r.timeIn,
      r.timeOut,
      r.tonnage,
      r.rent,
      r.challan,
      r.rent || r.challan ? fmt(num(r.rent) + num(r.challan)) : "",
    ];
    x = M;
    values.forEach((v, vi) => {
      const c = colsB[vi];
      cell(page, x, y, c.w, rowHB, fill);
      drawCellText(page, v, x, y, c.w, rowHB, font, 7.5);
      x += c.w;
    });
    y -= rowHB;
  });

  // ── Totals footer ──
  y -= 24;
  const totalsLine1 = safe(
    `Total Excavator Hours: ${fmt(t.excavatorHours)}   |   Breakdown Hours: ${fmt(
      t.breakdownTotal
    )}   |   Diesel Total: ${fmt(t.dieselTotal)} Ltr   |   Total Dumper Trips: ${fmt(
      t.dumperTrips
    )}   |   Total Tonnage: ${fmt(t.tonnageTotal)}`
  );
  page.drawText(totalsLine1, { x: M, y, size: 8.5, font, color: INK, maxWidth: W });

  y -= 14;
  const totalsLine2 = safe(
    `Total Rent: ${fmt(t.totalRent)}   |   Total Challan: ${fmt(t.totalChallan)}   |   GRAND TOTAL: Rs. ${fmt(
      t.grandTotal
    )}`
  );
  page.drawText(totalsLine2, { x: M, y, size: 9, font: bold, color: HEADER_DARK, maxWidth: W });

  // ── Notes ──
  if (d.notes?.trim()) {
    y -= 24;
    page.drawText(safe("NOTES:"), { x: M, y, size: 8, font: bold, color: MUTED });
    y -= 6;
    const boxH = 34;
    cell(page, M, y - boxH, W, boxH, rgb(0.97, 0.975, 0.98));
    drawCellText(page, d.notes.trim(), M, y - boxH, W, boxH, font, 8, INK, "left", 6);
    y -= boxH;
  }

  y -= 20;
  const sig = safe(`Fariq Awal: ${d.fariqAwal || "____________"}    Fariq Dom: ${
    d.fariqDom || "____________"
  }    Supervisor (Jabri): ${d.supervisor || "____________"}    Operator Sign: ${
    d.operatorSign || "____________"
  }`);
  page.drawText(sig, { x: M, y, size: 8.5, font, color: INK, maxWidth: W });

  // Branded footer
  page.drawText(safe("MineSheet — from the mountain, straight to the ledger"), {
    x: M,
    y: 20,
    size: 7,
    font,
    color: MUTED,
  });
  const pg = safe("Page 1");
  page.drawText(pg, {
    x: A4_L.w - M - font.widthOfTextAtSize(pg, 7),
    y: 20,
    size: 7,
    font,
    color: MUTED,
  });

  return await doc.save();
}

// ─── Expense sheet (portrait) ─────────────────────────────────────────────────

export async function buildExpensePdf(d: ExpenseData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const page = doc.addPage([A4_P.w, A4_P.h]);

  const M = 14;
  const W = A4_P.w - M * 2;
  const running = expenseRunningTotals(d.rows);

  const title = safe("EXPENSE SHEET");
  const tw = bold.widthOfTextAtSize(title, 14);
  page.drawText(title, {
    x: (A4_P.w - tw) / 2,
    y: A4_P.h - 34,
    size: 14,
    font: bold,
    color: HEADER_STEEL,
  });
  page.drawText(safe(`Date: ${fmtDate(d.date)}`), {
    x: M,
    y: A4_P.h - 52,
    size: 9,
    font: bold,
    color: INK,
  });
  page.drawText(nowStamp(), {
    x: A4_P.w - M - font.widthOfTextAtSize(nowStamp(), 7),
    y: A4_P.h - 52,
    size: 7,
    font,
    color: MUTED,
  });

  const cols = [
    { label: "Date of\nPayment", w: 78 },
    { label: "Methods of\nPayment", w: 88 },
    { label: "Paid To", w: 100 },
    { label: "Description", w: 168 },
    { label: "Amount\npaid", w: 70 },
    { label: "Sub Total", w: W - 504 },
  ];
  const headH = 28;
  const rowH = 22;
  let y = A4_P.h - 64 - headH;

  let x = M;
  for (const c of cols) {
    cell(page, x, y, c.w, headH, HEADER_STEEL);
    drawCellText(page, c.label, x, y, c.w, headH, bold, 7.5, WHITE);
    x += c.w;
  }
  y -= rowH;

  const rows = d.rows.slice(0, 20);
  rows.forEach((r, i) => {
    const fill = i % 2 === 1 ? ROW_ALT_GRAY : undefined;
    const values = [
      r.date ? fmtDate(r.date) : "",
      r.method,
      r.paidTo,
      r.description,
      r.amount ? fmt(num(r.amount)) : "",
      r.amount ? fmt(running[i]) : "",
    ];
    x = M;
    values.forEach((v, vi) => {
      const c = cols[vi];
      cell(page, x, y, c.w, rowH, fill);
      drawCellText(
        page,
        v,
        x,
        y,
        c.w,
        rowH,
        font,
        7.5,
        INK,
        vi === 3 ? "left" : "center"
      );
      x += c.w;
    });
    y -= rowH;
  });

  // Grand total
  y -= 8;
  const gt = expenseGrandTotal(d.rows);
  const label = safe("GRAND TOTAL:");
  const value = safe(`Rs. ${fmt(gt)}`);
  const valueW = bold.widthOfTextAtSize(value, 10);
  page.drawText(label, {
    x: A4_P.w - M - valueW - bold.widthOfTextAtSize(label, 10) - 12,
    y,
    size: 10,
    font: bold,
    color: INK,
  });
  page.drawRectangle({
    x: A4_P.w - M - valueW - 6,
    y: y - 4,
    width: valueW + 10,
    height: 16,
    color: ROW_ALT,
    borderColor: BORDER,
    borderWidth: 0.6,
  });
  page.drawText(value, {
    x: A4_P.w - M - valueW,
    y,
    size: 10,
    font: bold,
    color: HEADER_STEEL,
  });

  // Notes
  if (d.notes?.trim()) {
    y -= 26;
    page.drawText(safe("NOTES:"), { x: M, y, size: 8, font: bold, color: MUTED });
    y -= 6;
    const boxH = 34;
    cell(page, M, y - boxH, W, boxH, rgb(0.975, 0.98, 0.99));
    drawCellText(page, d.notes.trim(), M, y - boxH, W, boxH, font, 8, INK, "left", 6);
    y -= boxH;
  }

  // Branded footer
  page.drawText(safe("MineSheet — from the mountain, straight to the ledger"), {
    x: M,
    y: 20,
    size: 7,
    font,
    color: MUTED,
  });
  const pg = safe("Page 1");
  page.drawText(pg, {
    x: A4_P.w - M - font.widthOfTextAtSize(pg, 7),
    y: 20,
    size: 7,
    font,
    color: MUTED,
  });

  return await doc.save();
}

// ─── Public entry ─────────────────────────────────────────────────────────────

export async function buildPdf(
  type: SheetType,
  data: MiningData | ExpenseData
): Promise<Uint8Array> {
  return type === "mining"
    ? buildMiningPdf(data as MiningData)
    : buildExpensePdf(data as ExpenseData);
}
