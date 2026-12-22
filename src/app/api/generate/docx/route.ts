// ─── /api/generate/docx — native Word documents via docx ─────────────────────
// Recreates the two original templates as editable Word documents.

import { NextRequest, NextResponse } from "next/server";
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  Table,
  TableRow,
  TableCell,
  WidthType,
  BorderStyle,
  AlignmentType,
  HeadingLevel,
  VerticalAlign,
  ShadingType,
  convertMillimetersToTwip,
  type ISectionOptions,
} from "docx";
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
} from "@/lib/sheets/types";

export const runtime = "nodejs";

const HEADER_DARK = "214F69";
const ROW_ALT = "DEEBF7";
const HEADER_STEEL = "2E74B5";
const ROW_ALT_GRAY = "F2F2F2";

const thinBorder = { style: BorderStyle.SINGLE, size: 4, color: "73808A" };
const tableBorders = {
  top: thinBorder,
  bottom: thinBorder,
  left: thinBorder,
  right: thinBorder,
  insideHorizontal: thinBorder,
  insideVertical: thinBorder,
};

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const type = body.type as SheetType;

    let doc: Document;
    let filename: string;
    if (type === "mining") {
      filename = `Mining-Sheet_${(body.data as MiningData).date}_${(body.data as MiningData).shift}.docx`;
      doc = miningDocx(body.data as MiningData);
    } else if (type === "expense") {
      filename = `Expense-Sheet_${(body.data as ExpenseData).date}.docx`;
      doc = expenseDocx(body.data as ExpenseData);
    } else {
      return NextResponse.json({ error: "Invalid type" }, { status: 400 });
    }

    const buf = await Packer.toBuffer(doc);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    console.error("docx generation failed", e);
    return NextResponse.json({ error: "DOCX generation failed" }, { status: 500 });
  }
}

// ─── helpers ──────────────────────────────────────────────────────────────────

function headerCell(text: string, fill: string, widthPct: number) {
  return new TableCell({
    width: { size: widthPct, type: WidthType.PERCENTAGE },
    shading: { type: ShadingType.CLEAR, fill },
    verticalAlign: VerticalAlign.CENTER,
    children: text.split("\n").map(
      (line) =>
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({ text: line, bold: true, color: "FFFFFF", size: 15 }),
          ],
        })
    ),
  });
}

type DocxAlign = (typeof AlignmentType)[keyof typeof AlignmentType];

function dataCell(text: string, fill?: string, align: DocxAlign = AlignmentType.CENTER) {
  return new TableCell({
    verticalAlign: VerticalAlign.CENTER,
    shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
    children: [
      new Paragraph({
        alignment: align,
        children: [new TextRun({ text, size: 16 })],
      }),
    ],
  });
}

function cellWidths(widths: number[]) {
  const sum = widths.reduce((a, b) => a + b, 0);
  return widths.map((w) => Math.round((w / sum) * 100));
}

function titlePara(text: string, color: string, size = 28) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 120 },
    children: [
      new TextRun({ text, bold: true, size, color, font: "Calibri" }),
    ],
  });
}

function infoPara(text: string) {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { after: 200 },
    children: [new TextRun({ text, bold: true, size: 20, font: "Calibri" })],
  });
}

function sectionLabel(text: string) {
  return new Paragraph({
    spacing: { before: 200, after: 100 },
    children: [new TextRun({ text, bold: true, size: 20, font: "Calibri" })],
  });
}

// ─── Mining ───────────────────────────────────────────────────────────────────

function miningDocx(d: MiningData): Document {
  const t = miningTotals(d);

  const tableA = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders,
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          headerCell("Machine No\nDX140", HEADER_DARK, 8),
          headerCell("Operator Name", HEADER_DARK, 14),
          headerCell("Start Time", HEADER_DARK, 8),
          headerCell("Close Time", HEADER_DARK, 8),
          headerCell("Total Hours", HEADER_DARK, 8),
          headerCell("Diesel Used (Ltr)", HEADER_DARK, 9),
          headerCell("Breakdown Hours", HEADER_DARK, 9),
          headerCell("Work Type Loading/Cutting", HEADER_DARK, 12),
          headerCell("Remarks", HEADER_DARK, 24),
        ],
      }),
      ...d.excavators.slice(0, 8).map(
        (r, i) =>
          new TableRow({
            height: { value: convertMillimetersToTwip(8), rule: "atLeast" },
            children: [
              dataCell("DX140", i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.operatorName, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.startTime, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.closeTime, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(
                r.startTime && r.closeTime ? fmt(excavatorRowHours(r)) : "",
                i % 2 === 1 ? ROW_ALT : undefined
              ),
              dataCell(r.dieselUsed, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.breakdownHours, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.workType, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(
                r.remarks,
                i % 2 === 1 ? ROW_ALT : undefined,
                AlignmentType.LEFT
              ),
            ],
          })
      ),
    ],
  });

  const tableB = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders,
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          headerCell("S.No", HEADER_DARK, 5),
          headerCell("Dumper / Truck No", HEADER_DARK, 13),
          headerCell("Driver", HEADER_DARK, 13),
          headerCell("Trips", HEADER_DARK, 6),
          headerCell("Time In", HEADER_DARK, 8),
          headerCell("Time Out", HEADER_DARK, 8),
          headerCell("Tonnage", HEADER_DARK, 8),
          headerCell("Rent\n2000/-", HEADER_DARK, 9),
          headerCell("Challan\n350/-", HEADER_DARK, 9),
          headerCell("Total\n2350/-", HEADER_DARK, 9),
        ],
      }),
      ...d.dumpers.map(
        (r, i) =>
          new TableRow({
            height: { value: convertMillimetersToTwip(7.5), rule: "atLeast" },
            children: [
              dataCell(String(i + 1), i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.truckNo, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.driver, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.trips, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.timeIn, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.timeOut, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.tonnage, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.rent, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(r.challan, i % 2 === 1 ? ROW_ALT : undefined),
              dataCell(
                r.rent || r.challan ? fmt(Number(r.rent || 0) + Number(r.challan || 0)) : "",
                i % 2 === 1 ? ROW_ALT : undefined
              ),
            ],
          })
      ),
    ],
  });

  const totals = new Paragraph({
    spacing: { before: 240, after: 60 },
    children: [
      new TextRun({
        text: `Total Excavator Hours: ${fmt(t.excavatorHours)}   |   Breakdown Hours: ${fmt(t.breakdownTotal)}   |   Diesel Total: ${fmt(t.dieselTotal)} Ltr   |   Total Dumper Trips: ${fmt(t.dumperTrips)}   |   Total Tonnage: ${fmt(t.tonnageTotal)}`,
        bold: true,
        size: 17,
        font: "Calibri",
      }),
    ],
  });

  const grandLine = new Paragraph({
    spacing: { after: 60 },
    children: [
      new TextRun({
        text: `Total Rent: ${fmt(t.totalRent)}   |   Total Challan: ${fmt(t.totalChallan)}   |   GRAND TOTAL: Rs. ${fmt(t.grandTotal)}`,
        bold: true,
        size: 20,
        color: HEADER_DARK,
        font: "Calibri",
      }),
    ],
  });

  const signatures = new Paragraph({
    spacing: { before: 120 },
    children: [
      new TextRun({
        text: `Fariq Awal: ${d.fariqAwal || "____________"}    Fariq Dom: ${d.fariqDom || "____________"}    Supervisor (Jabri): ${d.supervisor || "____________"}    Operator Sign: ${d.operatorSign || "____________"}`,
        size: 17,
        font: "Calibri",
      }),
    ],
  });

  const notesBlock = d.notes?.trim()
    ? [
        sectionLabel("NOTES"),
        new Paragraph({
          spacing: { after: 120 },
          border: {
            top: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            left: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            right: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
          },
          shading: { type: ShadingType.CLEAR, fill: "FAFBFC" },
          children: [
            new TextRun({
              text: d.notes.trim(),
              size: 18,
              italics: true,
              color: "3B4750",
              font: "Calibri",
            }),
          ],
        }),
      ]
    : [];

  const stamp = new Paragraph({
    spacing: { before: 160 },
    children: [
      new TextRun({
        text: `Generated: ${new Date().toLocaleString(undefined, {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })} · MineSheet — from the mountain, straight to the ledger`,
        size: 14,
        italics: true,
        color: "73808A",
        font: "Calibri",
      }),
    ],
  });

  const sections: ISectionOptions[] = [
    {
      properties: {
        page: {
          size: {
            orientation: "landscape",
            width: convertMillimetersToTwip(297),
            height: convertMillimetersToTwip(210),
          },
          margin: { top: 720, bottom: 720, left: 720, right: 720 },
        },
      },
      children: [
        titlePara("MINING DAILY WORKING SHEET - EXCAVATOR & LOCAL DUMPER", HEADER_DARK),
        infoPara(`Site: ${d.site}   |   Date: ${fmtDate(d.date)}   |   Shift: ${d.shift}`),
        sectionLabel("A) EXCAVATOR WORK - DX140 (208 Hours Monthly)"),
        tableA,
        sectionLabel("B) LOCAL DUMPER / TRUCK WORK - Lattrite Material (40 Ton)"),
        tableB,
        totals,
        grandLine,
        ...notesBlock,
        signatures,
        stamp,
      ],
    },
  ];

  return new Document({ sections, creator: "MineSheet" });
}

// ─── Expense ──────────────────────────────────────────────────────────────────

function expenseDocx(d: ExpenseData): Document {
  const running = expenseRunningTotals(d.rows);

  const table = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders,
    rows: [
      new TableRow({
        tableHeader: true,
        children: [
          headerCell("Date of\nPayment", HEADER_STEEL, 14),
          headerCell("Methods of\nPayment", HEADER_STEEL, 15),
          headerCell("Paid To", HEADER_STEEL, 17),
          headerCell("Description", HEADER_STEEL, 28),
          headerCell("Amount\npaid", HEADER_STEEL, 13),
          headerCell("Sub Total", HEADER_STEEL, 13),
        ],
      }),
      ...d.rows.slice(0, 20).map(
        (r, i) =>
          new TableRow({
            height: { value: convertMillimetersToTwip(7), rule: "atLeast" },
            children: [
              dataCell(r.date ? fmtDate(r.date) : "", i % 2 === 1 ? ROW_ALT_GRAY : undefined),
              dataCell(r.method, i % 2 === 1 ? ROW_ALT_GRAY : undefined),
              dataCell(r.paidTo, i % 2 === 1 ? ROW_ALT_GRAY : undefined),
              dataCell(r.description, i % 2 === 1 ? ROW_ALT_GRAY : undefined, AlignmentType.LEFT),
              dataCell(r.amount ? fmt(Number(r.amount)) : "", i % 2 === 1 ? ROW_ALT_GRAY : undefined),
              dataCell(r.amount ? fmt(running[i]) : "", i % 2 === 1 ? ROW_ALT_GRAY : undefined),
            ],
          })
      ),
    ],
  });

  const grand = new Paragraph({
    alignment: AlignmentType.RIGHT,
    spacing: { before: 240 },
    children: [
      new TextRun({ text: "GRAND TOTAL:  ", bold: true, size: 22, font: "Calibri" }),
      new TextRun({
        text: `Rs. ${fmt(expenseGrandTotal(d.rows))}`,
        bold: true,
        size: 22,
        color: HEADER_STEEL,
        font: "Calibri",
      }),
    ],
  });

  const notesBlock = d.notes?.trim()
    ? [
        new Paragraph({
          spacing: { before: 200, after: 100 },
          children: [new TextRun({ text: "NOTES", bold: true, size: 20, font: "Calibri" })],
        }),
        new Paragraph({
          spacing: { after: 120 },
          border: {
            top: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            bottom: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            left: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
            right: { style: BorderStyle.SINGLE, size: 4, color: "B9C4CC" },
          },
          shading: { type: ShadingType.CLEAR, fill: "FAFBFC" },
          children: [
            new TextRun({
              text: d.notes.trim(),
              size: 18,
              italics: true,
              color: "3B4750",
              font: "Calibri",
            }),
          ],
        }),
      ]
    : [];

  const stamp = new Paragraph({
    spacing: { before: 160 },
    children: [
      new TextRun({
        text: `Generated: ${new Date().toLocaleString(undefined, {
          day: "2-digit",
          month: "short",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })} · MineSheet — from the mountain, straight to the ledger`,
        size: 14,
        italics: true,
        color: "73808A",
        font: "Calibri",
      }),
    ],
  });

  return new Document({
    creator: "MineSheet",
    sections: [
      {
        properties: {
          page: {
            size: {
              width: convertMillimetersToTwip(210),
              height: convertMillimetersToTwip(297),
            },
            margin: { top: 720, bottom: 720, left: 720, right: 720 },
          },
        },
        children: [
          titlePara("EXPENSE SHEET", HEADER_STEEL),
          infoPara(`Date: ${fmtDate(d.date)}`),
          table,
          grand,
          ...notesBlock,
          stamp,
        ],
      },
    ],
  });
}
