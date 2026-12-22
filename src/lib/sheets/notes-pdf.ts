// ─── Client-side list PDF builder for Notes & Journal ─────────────────────────
"use client";

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const INK = rgb(0.23, 0.28, 0.32);
const MUTED = rgb(0.45, 0.51, 0.56);
const TEAL = rgb(0.059, 0.522, 0.49); // #0F8A7D
const BORDER = rgb(0.8, 0.85, 0.88);

function safe(t: string): string {
  return (t ?? "")
    .replace(/[\u0100-\uFFFF]/g, "")
    .replace(/[\r\n]+/g, " ");
}

function wrap(font: import("pdf-lib").PDFFont, text: string, size: number, maxW: number): string[] {
  const lines: string[] = [];
  for (const para of text.split("\n")) {
    if (!para) {
      lines.push("");
      continue;
    }
    let cur = "";
    for (const wd of para.split(" ")) {
      const t = cur ? cur + " " + wd : wd;
      if (font.widthOfTextAtSize(t, size) > maxW && cur) {
        lines.push(cur);
        cur = wd;
      } else cur = t;
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

export interface ListPdfEntry {
  heading: string; // e.g. "03 Nov 2026 · 08:14"
  body: string;
}

export async function buildListPdf(
  title: string,
  entries: ListPdfEntry[]
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const A4 = { w: 595.28, h: 841.89 };
  const M = 46;
  const W = A4.w - M * 2;

  let page = doc.addPage([A4.w, A4.h]);
  let y = A4.h - M;

  const stamp = safe(
    `Generated ${new Date().toLocaleString(undefined, {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    })}`
  );

  const newPage = () => {
    page = doc.addPage([A4.w, A4.h]);
    y = A4.h - M;
  };

  // Header block
  page.drawText(safe(title), { x: M, y: y - 14, size: 16, font: bold, color: TEAL });
  page.drawText(safe(`MineSheet · ${entries.length} ${entries.length === 1 ? "entry" : "entries"}`), {
    x: M,
    y: y - 30,
    size: 9,
    font,
    color: MUTED,
  });
  const sw = font.widthOfTextAtSize(stamp, 8);
  page.drawText(stamp, { x: A4.w - M - sw, y: y - 14, size: 8, font, color: MUTED });
  y -= 44;
  page.drawLine({
    start: { x: M, y },
    end: { x: A4.w - M, y },
    thickness: 1,
    color: BORDER,
  });
  y -= 18;

  if (entries.length === 0) {
    page.drawText(safe("Nothing here yet — add your first entry in MineSheet."), {
      x: M,
      y,
      size: 10,
      font,
      color: MUTED,
    });
  }

  for (const e of entries) {
    const headLines = wrap(bold, safe(e.heading), 9.5, W);
    const bodyLines = wrap(font, safe(e.body), 10, W);
    const blockH = headLines.length * 13 + bodyLines.length * 14 + 16;

    if (y - blockH < M + 30) newPage();

    page.drawText(headLines[0], { x: M, y, size: 9.5, font: bold, color: TEAL });
    y -= 13;
    for (const ln of bodyLines) {
      page.drawText(ln, { x: M, y, size: 10, font, color: INK });
      y -= 14;
    }
    y -= 6;
    page.drawLine({
      start: { x: M, y: y + 2 },
      end: { x: A4.w - M, y: y + 2 },
      thickness: 0.6,
      color: BORDER,
    });
    y -= 10;
  }

  // Footer on every page
  for (const p of doc.getPages()) {
    p.drawText(safe("MineSheet — from the mountain, straight to the ledger"), {
      x: M,
      y: 26,
      size: 7.5,
      font,
      color: MUTED,
    });
  }

  return await doc.save();
}
