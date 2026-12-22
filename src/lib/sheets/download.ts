// ─── Download helpers (browser) ───────────────────────────────────────────────
"use client";

import { buildPdf } from "./pdf";
import {
  type SheetType,
  type MiningData,
  type ExpenseData,
  fileStem,
} from "./types";

export function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadPdf(
  type: SheetType,
  data: MiningData | ExpenseData
): Promise<void> {
  const bytes = await buildPdf(type, data);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: "application/pdf",
  });
  triggerBlobDownload(blob, `${fileStem(type, data)}.pdf`);
}

export async function downloadExcel(
  type: SheetType,
  data: MiningData | ExpenseData
): Promise<void> {
  const res = await fetch("/api/generate/excel", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, data }),
  });
  if (!res.ok) throw new Error(`Excel generation failed (${res.status})`);
  const blob = await res.blob();
  triggerBlobDownload(blob, `${fileStem(type, data)}.xlsx`);
}

export async function downloadDocx(
  type: SheetType,
  data: MiningData | ExpenseData
): Promise<void> {
  const res = await fetch("/api/generate/docx", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type, data }),
  });
  if (!res.ok) throw new Error(`Word generation failed (${res.status})`);
  const blob = await res.blob();
  triggerBlobDownload(blob, `${fileStem(type, data)}.docx`);
}

export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface DownloadProgress {
  step: "pdf" | "excel" | "docx" | "done";
  status: "pending" | "active" | "success" | "error";
  error?: string;
}

/** Downloads all three formats separately, one after another. */
export async function downloadAllFormats(
  type: SheetType,
  data: MiningData | ExpenseData,
  onProgress: (p: DownloadProgress) => void
) {
  // 1) PDF (on-device, instant)
  onProgress({ step: "pdf", status: "active" });
  try {
    await downloadPdf(type, data);
    onProgress({ step: "pdf", status: "success" });
  } catch (e) {
    onProgress({
      step: "pdf",
      status: "error",
      error: e instanceof Error ? e.message : "PDF failed",
    });
  }
  await wait(700);

  // 2) Excel
  onProgress({ step: "excel", status: "active" });
  try {
    await downloadExcel(type, data);
    onProgress({ step: "excel", status: "success" });
  } catch (e) {
    onProgress({
      step: "excel",
      status: "error",
      error: e instanceof Error ? e.message : "Excel failed",
    });
  }
  await wait(700);

  // 3) Word
  onProgress({ step: "docx", status: "active" });
  try {
    await downloadDocx(type, data);
    onProgress({ step: "docx", status: "success" });
  } catch (e) {
    onProgress({
      step: "docx",
      status: "error",
      error: e instanceof Error ? e.message : "Word failed",
    });
  }
  onProgress({ step: "done", status: "success" });
}
