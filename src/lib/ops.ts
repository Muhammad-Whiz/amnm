// ─── Shared operations helpers (server-side; single source of truth) ─────────

export interface SheetTotals {
  excavatorMinutes: number;
  breakdownMinutes: number;
  dieselLtr: number;
  trips: number;
  tonnageTons: number;
  rentPaisa: number;
  challanPaisa: number;
  grandPaisa: number;
}

/** Compute a DailySheet's operational + financial totals from its logs. */
export function sheetTotals(sheet: {
  excavatorLogs: { totalMinutes: number; breakdownMinutes: number; dieselLtr: number }[];
  dumperLogs: { trips: number; tonnageTons: number; rentTotalPaisa: number; challanTotalPaisa: number; grandTotalPaisa: number }[];
}): SheetTotals {
  const t: SheetTotals = {
    excavatorMinutes: 0, breakdownMinutes: 0, dieselLtr: 0,
    trips: 0, tonnageTons: 0, rentPaisa: 0, challanPaisa: 0, grandPaisa: 0,
  };
  for (const e of sheet.excavatorLogs) {
    t.excavatorMinutes += e.totalMinutes;
    t.breakdownMinutes += e.breakdownMinutes;
    t.dieselLtr += e.dieselLtr;
  }
  for (const d of sheet.dumperLogs) {
    t.trips += d.trips;
    t.tonnageTons += d.tonnageTons;
    t.rentPaisa += d.rentTotalPaisa;
    t.challanPaisa += d.challanTotalPaisa;
    t.grandPaisa += d.grandTotalPaisa;
  }
  return t;
}

export function clampInt(v: unknown, min: number, max: number): number {
  const n = Math.round(Number(v ?? 0));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
