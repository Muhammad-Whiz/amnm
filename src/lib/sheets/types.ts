// ─── MineSheet core domain ────────────────────────────────────────────────────
// Shared types, defaults and pure calculation helpers used by the UI,
// the client-side PDF generator and the server-side Excel/DOCX generators.

export type SheetType = "mining" | "expense";
export type Shift = "Day" | "Night";
export type WorkType = "Loading" | "Cutting" | "";

export const PAYMENT_METHODS = [
  "Cash",
  "Bank Transfer",
  "JazzCash",
  "EasyPaisa",
  "Cheque",
  "Other",
] as const;

// ─── Mining sheet ─────────────────────────────────────────────────────────────

export interface ExcavatorRow {
  operatorName: string;
  startTime: string; // "HH:MM"
  closeTime: string; // "HH:MM"
  dieselUsed: string; // litres
  breakdownHours: string;
  workType: WorkType;
  remarks: string;
}

export interface DumperRow {
  truckNo: string;
  driver: string;
  trips: string;
  timeIn: string;
  timeOut: string;
  tonnage: string;
  rent: string; // auto: trips × 2000 (editable)
  challan: string; // auto: trips × 350 (editable)
}

export interface MiningData {
  site: string;
  date: string; // yyyy-mm-dd
  shift: Shift;
  excavators: ExcavatorRow[];
  dumpers: DumperRow[];
  fariqAwal: string;
  fariqDom: string;
  supervisor: string;
  operatorSign: string;
  notes: string; // free-form notes printed in every export
}

// ─── Expense sheet ────────────────────────────────────────────────────────────

export interface ExpenseRow {
  date: string;
  method: string;
  paidTo: string;
  description: string;
  amount: string;
}

export interface ExpenseData {
  date: string;
  rows: ExpenseRow[];
  notes: string; // free-form notes printed in every export
}

// ─── Factories ────────────────────────────────────────────────────────────────

export const todayISO = () => new Date().toISOString().slice(0, 10);

export const emptyExcavator = (): ExcavatorRow => ({
  operatorName: "",
  startTime: "",
  closeTime: "",
  dieselUsed: "",
  breakdownHours: "",
  workType: "",
  remarks: "",
});

export const emptyDumper = (): DumperRow => ({
  truckNo: "",
  driver: "",
  trips: "",
  timeIn: "",
  timeOut: "",
  tonnage: "",
  rent: "",
  challan: "",
});

export const emptyExpenseRow = (): ExpenseRow => ({
  date: "",
  method: "",
  paidTo: "",
  description: "",
  amount: "",
});

export const defaultMiningData = (): MiningData => ({
  site: "Lattrite Jabri Site",
  date: todayISO(),
  shift: "Day",
  excavators: [emptyExcavator(), emptyExcavator(), emptyExcavator()],
  dumpers: Array.from({ length: 8 }, emptyDumper),
  fariqAwal: "",
  fariqDom: "",
  supervisor: "",
  operatorSign: "",
  notes: "",
});

export const defaultExpenseData = (): ExpenseData => ({
  date: todayISO(),
  rows: Array.from({ length: 10 }, emptyExpenseRow),
  notes: "",
});

// ─── Parsing helpers ──────────────────────────────────────────────────────────

export const num = (v: string | number | null | undefined): number => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  const n = parseFloat(String(v ?? "").replace(/,/g, ""));
  return isFinite(n) ? n : 0;
};

export const fmt = (v: number): string => {
  const rounded = Math.round(v * 100) / 100;
  return rounded.toLocaleString("en-US", { maximumFractionDigits: 2 });
};

export const fmtDate = (iso: string): string => {
  if (!iso) return "____/____/____";
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
};

// ─── Calculations: mining ─────────────────────────────────────────────────────

/** Hours between two "HH:MM" times; handles overnight (close < start → +24h). */
export function totalHoursBetween(start: string, close: string): number {
  if (!start || !close) return 0;
  const [sh, sm] = start.split(":").map(Number);
  const [ch, cm] = close.split(":").map(Number);
  if ([sh, sm, ch, cm].some((n) => !isFinite(n))) return 0;
  let mins = ch * 60 + cm - (sh * 60 + sm);
  if (mins < 0) mins += 24 * 60;
  return Math.round((mins / 60) * 100) / 100;
}

export const excavatorRowHours = (r: ExcavatorRow) =>
  totalHoursBetween(r.startTime, r.closeTime);

export interface MiningTotals {
  excavatorHours: number;
  dieselTotal: number;
  breakdownTotal: number;
  dumperTrips: number;
  totalRent: number;
  totalChallan: number;
  grandTotal: number;
  tonnageTotal: number;
}

export function miningTotals(d: MiningData): MiningTotals {
  const excavatorHours = d.excavators.reduce((s, r) => s + excavatorRowHours(r), 0);
  const dieselTotal = d.excavators.reduce((s, r) => s + num(r.dieselUsed), 0);
  const breakdownTotal = d.excavators.reduce((s, r) => s + num(r.breakdownHours), 0);
  const dumperTrips = d.dumpers.reduce((s, r) => s + num(r.trips), 0);
  const totalRent = d.dumpers.reduce((s, r) => s + num(r.rent), 0);
  const totalChallan = d.dumpers.reduce((s, r) => s + num(r.challan), 0);
  const tonnageTotal = d.dumpers.reduce((s, r) => s + num(r.tonnage), 0);
  const grandTotal = totalRent + totalChallan;
  return {
    excavatorHours,
    dieselTotal,
    breakdownTotal,
    dumperTrips,
    totalRent,
    totalChallan,
    grandTotal,
    tonnageTotal,
  };
}

export const DUMPER_RENT_PER_TRIP = 2000;
export const DUMPER_CHALLAN_PER_TRIP = 350;

// ─── Calculations: expense ────────────────────────────────────────────────────

/** Running (cumulative) sub-total up to and including row i. */
export function expenseRunningTotals(rows: ExpenseRow[]): number[] {
  let acc = 0;
  return rows.map((r) => {
    acc += num(r.amount);
    return acc;
  });
}

export const expenseGrandTotal = (rows: ExpenseRow[]): number =>
  rows.reduce((s, r) => s + num(r.amount), 0);

// ─── File naming ──────────────────────────────────────────────────────────────

const sanitize = (s: string) =>
  s.replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").slice(0, 40) || "Sheet";

export function fileStem(type: SheetType, data: MiningData | ExpenseData): string {
  if (type === "mining") {
    const d = data as MiningData;
    return `Mining-Sheet_${sanitize(d.site)}_${d.date}_${d.shift}`;
  }
  const d = data as ExpenseData;
  return `Expense-Sheet_${d.date}`;
}

// ─── Validation ───────────────────────────────────────────────────────────────

export function hasMeaningfulData(type: SheetType, data: MiningData | ExpenseData): boolean {
  if (type === "mining") {
    const d = data as MiningData;
    const rowFilled = (r: ExcavatorRow) =>
      r.operatorName || r.startTime || r.closeTime || r.dieselUsed || r.remarks;
    const dumperFilled = (r: DumperRow) =>
      r.truckNo || r.driver || r.trips || r.timeIn || r.timeOut || r.tonnage;
    return d.excavators.some(rowFilled) || d.dumpers.some(dumperFilled);
  }
  const d = data as ExpenseData;
  return d.rows.some(
    (r) => r.date || r.method || r.paidTo || r.description || r.amount
  );
}
