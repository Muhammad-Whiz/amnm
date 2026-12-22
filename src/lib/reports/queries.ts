// ─── Report data loaders — every figure computed from REAL records ───────────
import { db } from "@/lib/db";
import { sheetTotals } from "@/lib/ops";

export interface Section {
  heading?: string;
  note?: string;
  columns: { key: string; label: string; align?: "left" | "right" }[];
  rows: Record<string, string | number>[];
  totalsRow?: Record<string, string | number>;
}

export async function siteReport(orgId: string, siteId: string, from: string, to: string) {
  const site = await db.site.findFirst({ where: { id: siteId, orgId } });
  if (!site) return { empty: true as const, sections: [] as Section[], meta: {} };

  const sheets = await db.dailySheet.findMany({
    where: { orgId, siteId, deletedAt: null, date: { gte: from, lte: to } },
    orderBy: { date: "asc" },
    include: { excavatorLogs: true, dumperLogs: true },
  });
  const expenses = await db.expense.findMany({
    where: { orgId, siteId, deletedAt: null, status: "APPROVED", date: { gte: from, lte: to } },
    select: { amountPaisa: true, date: true },
  });
  const incomes = await db.income.findMany({
    where: { orgId, siteId, deletedAt: null, date: { gte: from, lte: to } },
    select: { amountPaisa: true, date: true },
  });

  if (sheets.length === 0 && expenses.length === 0 && incomes.length === 0) {
    return {
      empty: true as const,
      sections: [],
      meta: { site: site.name, from, to, note: "No records in this period." },
    };
  }

  const dayMap = new Map<string, { minutes: number; trips: number; tons: number; diesel: number; rent: number; challan: number }>();
  for (const s of sheets) {
    const t = sheetTotals(s);
    const cur = dayMap.get(s.date) ?? { minutes: 0, trips: 0, tons: 0, diesel: 0, rent: 0, challan: 0 };
    cur.minutes += t.excavatorMinutes;
    cur.trips += t.trips;
    cur.tons += t.tonnageTons;
    cur.diesel += t.dieselLtr;
    cur.rent += t.rentPaisa;
    cur.challan += t.challanPaisa;
    dayMap.set(s.date, cur);
  }
  const expByDay = new Map<string, number>();
  for (const e of expenses) expByDay.set(e.date, (expByDay.get(e.date) ?? 0) + e.amountPaisa);
  const incByDay = new Map<string, number>();
  for (const i of incomes) incByDay.set(i.date, (incByDay.get(i.date) ?? 0) + i.amountPaisa);

  const dates = [...new Set([...dayMap.keys(), ...expByDay.keys(), ...incByDay.keys()])].sort();

  const rupees = (p: number) => Math.round(p) / 100;
  const daily: Section = {
    heading: "Daily operations & finance",
    columns: [
      { key: "date", label: "Date" },
      { key: "hours", label: "Exc hours" },
      { key: "trips", label: "Trips", align: "right" as const },
      { key: "tons", label: "Tonnes", align: "right" as const },
      { key: "diesel", label: "Diesel L", align: "right" as const },
      { key: "rent", label: "Rent PKR", align: "right" as const },
      { key: "challan", label: "Challan PKR", align: "right" as const },
      { key: "expense", label: "Expense PKR", align: "right" as const },
      { key: "income", label: "Income PKR", align: "right" as const },
    ],
    rows: dates.map((d) => {
      const o = dayMap.get(d);
      const hours = o ? `${Math.floor(o.minutes / 60)}h ${o.minutes % 60}m` : "—";
      return {
        date: d, hours,
        trips: o?.trips ?? 0, tons: o?.tons ?? 0, diesel: o?.diesel ?? 0,
        rent: o ? rupees(o.rent) : 0, challan: o ? rupees(o.challan) : 0,
        expense: rupees(expByDay.get(d) ?? 0), income: rupees(incByDay.get(d) ?? 0),
      };
    }),
    totalsRow: {
      date: "TOTAL",
      hours: `${Math.floor([...dayMap.values()].reduce((s, v) => s + v.minutes, 0) / 60)}h`,
      trips: [...dayMap.values()].reduce((s, v) => s + v.trips, 0),
      tons: [...dayMap.values()].reduce((s, v) => s + v.tons, 0),
      diesel: [...dayMap.values()].reduce((s, v) => s + v.diesel, 0),
      rent: rupees([...dayMap.values()].reduce((s, v) => s + v.rent, 0)),
      challan: rupees([...dayMap.values()].reduce((s, v) => s + v.challan, 0)),
      expense: rupees(expenses.reduce((s, e) => s + e.amountPaisa, 0)),
      income: rupees(incomes.reduce((s, i) => s + i.amountPaisa, 0)),
    },
  };

  return {
    empty: false as const,
    sections: [daily],
    meta: {
      site: site.name, from, to,
      recordedNote: "All figures from recorded AM&M data.",
    },
  };
}

export async function machinePerformance(orgId: string, from: string, to: string, siteId?: string) {
  const sheets = await db.dailySheet.findMany({
    where: { orgId, deletedAt: null, date: { gte: from, lte: to }, ...(siteId ? { siteId } : {}) },
    include: { excavatorLogs: true, site: { select: { name: true } } },
  });
  const map = new Map<string, { code: string; minutes: number; diesel: number; breakdown: number; days: Set<string> }>();
  for (const s of sheets) {
    for (const e of s.excavatorLogs) {
      const key = e.machineId ?? (e.machineCode || "Unknown");
      const cur = map.get(key) ?? { code: e.machineCode || "Unknown", minutes: 0, diesel: 0, breakdown: 0, days: new Set<string>() };
      cur.minutes += e.totalMinutes;
      cur.diesel += e.dieselLtr;
      cur.breakdown += e.breakdownMinutes;
      cur.days.add(s.date);
      cur.code = e.machineCode || cur.code;
      map.set(key, cur);
    }
  }
  if (map.size === 0) return { empty: true as const, sections: [] as Section[], meta: { from, to, note: "No excavator records in this period." } };

  const rupees = (p: number) => Math.round(p) / 100;
  void rupees;
  const rows = [...map.values()].map((m) => {
    const days = m.days.size;
    const expected = days * 600; // 10h standard shift — labelled as estimate
    const util = expected > 0 ? Math.round((m.minutes / expected) * 100) : 0;
    return {
      machine: m.code,
      daysWorked: days,
      hours: `${Math.floor(m.minutes / 60)}h ${m.minutes % 60}m`,
      breakdown: `${Math.floor(m.breakdown / 60)}h ${m.breakdown % 60}m`,
      dieselL: m.diesel,
      utilization: `${util}% (est)`,
    };
  });

  return {
    empty: false as const,
    sections: [{
      heading: "Excavator performance",
      columns: [
        { key: "machine", label: "Machine" }, { key: "daysWorked", label: "Days", align: "right" as const },
        { key: "hours", label: "Total hours", align: "right" as const }, { key: "breakdown", label: "Breakdown", align: "right" as const },
        { key: "dieselL", label: "Diesel L", align: "right" as const }, { key: "utilization", label: "Utilization", align: "right" as const },
      ],
      rows,
      note: "Utilization = worked hours ÷ (days × 10h standard shift) — an estimate, not a recorded figure.",
    }] as Section[],
    meta: { from, to },
  };
}

export async function dumperPerformance(orgId: string, from: string, to: string, siteId?: string) {
  const sheets = await db.dailySheet.findMany({
    where: { orgId, deletedAt: null, date: { gte: from, lte: to }, ...(siteId ? { siteId } : {}) },
    include: { dumperLogs: true },
  });
  const map = new Map<string, { truck: string; trips: number; tons: number; rent: number; challan: number; days: Set<string> }>();
  for (const s of sheets) {
    for (const d of s.dumperLogs) {
      const key = d.truckId ?? (d.truckNumber || "Unknown");
      const cur = map.get(key) ?? { truck: d.truckNumber || "Unknown", trips: 0, tons: 0, rent: 0, challan: 0, days: new Set<string>() };
      cur.trips += d.trips;
      cur.tons += d.tonnageTons;
      cur.rent += d.rentTotalPaisa;
      cur.challan += d.challanTotalPaisa;
      cur.days.add(s.date);
      cur.truck = d.truckNumber || cur.truck;
      map.set(key, cur);
    }
  }
  if (map.size === 0) return { empty: true as const, sections: [] as Section[], meta: { from, to, note: "No dumper records in this period." } };

  const rows = [...map.values()].map((d) => ({
    truck: d.truck,
    days: d.days.size,
    trips: d.trips,
    tonnage: d.tons,
    rent: Math.round(d.rent) / 100,
    challan: Math.round(d.challan) / 100,
    total: Math.round(d.rent + d.challan) / 100,
  }));

  return {
    empty: false as const,
    sections: [{
      heading: "Dumper performance",
      columns: [
        { key: "truck", label: "Truck" }, { key: "days", label: "Days", align: "right" as const },
        { key: "trips", label: "Trips", align: "right" as const }, { key: "tonnage", label: "Tonnes", align: "right" as const },
        { key: "rent", label: "Rent PKR", align: "right" as const }, { key: "challan", label: "Challan PKR", align: "right" as const },
        { key: "total", label: "Total PKR", align: "right" as const },
      ],
      rows,
      totalsRow: {
        truck: "TOTAL", days: "", trips: rows.reduce((s, r) => s + r.trips, 0),
        tonnage: rows.reduce((s, r) => s + r.tonnage, 0),
        rent: rows.reduce((s, r) => s + r.rent, 0),
        challan: rows.reduce((s, r) => s + r.challan, 0),
        total: rows.reduce((s, r) => s + r.total, 0),
      },
    }] as Section[],
    meta: { from, to },
  };
}

export async function expenseBreakdown(orgId: string, from: string, to: string, siteId?: string) {
  const expenses = await db.expense.findMany({
    where: { orgId, deletedAt: null, status: "APPROVED", date: { gte: from, lte: to }, ...(siteId ? { siteId } : {}) },
    select: { category: true, method: true, amountPaisa: true },
  });
  if (expenses.length === 0) return { empty: true as const, sections: [] as Section[], meta: { from, to, note: "No approved expenses in this period." } };

  const byCat = new Map<string, number>();
  const byMethod = new Map<string, number>();
  let total = 0;
  for (const e of expenses) {
    total += e.amountPaisa;
    byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amountPaisa);
    byMethod.set(e.method, (byMethod.get(e.method) ?? 0) + e.amountPaisa);
  }
  const rupees = (p: number) => Math.round(p) / 100;
  return {
    empty: false as const,
    sections: [
      {
        heading: "By category",
        columns: [{ key: "category", label: "Category" }, { key: "total", label: "Total PKR", align: "right" as const }],
        rows: [...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, p]) => ({ category: c, total: rupees(p) })),
        totalsRow: { category: "TOTAL", total: rupees(total) },
      },
      {
        heading: "By payment method",
        columns: [{ key: "method", label: "Method" }, { key: "total", label: "Total PKR", align: "right" as const }],
        rows: [...byMethod.entries()].sort((a, b) => b[1] - a[1]).map(([m, p]) => ({ method: m, total: rupees(p) })),
      },
    ],
    meta: { from, to },
  };
}

export async function incomeStatement(orgId: string, from: string, to: string, siteId?: string) {
  const [incomes, expenses] = await Promise.all([
    db.income.findMany({ where: { orgId, deletedAt: null, date: { gte: from, lte: to }, ...(siteId ? { siteId } : {}) }, select: { amountPaisa: true } }),
    db.expense.findMany({ where: { orgId, deletedAt: null, status: "APPROVED", date: { gte: from, lte: to }, ...(siteId ? { siteId } : {}) }, select: { amountPaisa: true, category: true } }),
  ]);
  const revenue = incomes.reduce((s, i) => s + i.amountPaisa, 0);
  const byCat = new Map<string, number>();
  for (const e of expenses) byCat.set(e.category, (byCat.get(e.category) ?? 0) + e.amountPaisa);
  const expenseTotal = expenses.reduce((s, e) => s + e.amountPaisa, 0);
  const rupees = (p: number) => Math.round(p) / 100;

  return {
    empty: incomes.length === 0 && expenses.length === 0,
    sections: [{
      heading: "Income statement (recorded figures)",
      columns: [{ key: "line", label: "Line" }, { key: "amount", label: "PKR", align: "right" as const }],
      rows: [
        { line: "Recorded revenue", amount: rupees(revenue) },
        ...[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([c, p]) => ({ line: `  ${c}`, amount: rupees(p) })),
        { line: "Total expenses", amount: rupees(expenseTotal) },
      ],
      totalsRow: { line: "NET (recorded)", amount: rupees(revenue - expenseTotal) },
      note: "Net = recorded income − recorded approved expenses. Not a statutory profit figure.",
    }],
    meta: { from, to },
  };
}

export async function trialBalance(orgId: string) {
  const entries = await db.journalEntry.findMany({
    where: { orgId, deletedAt: null },
    select: { lines: { select: { accountCode: true, debitPaisa: true, creditPaisa: true } } },
  });
  const map = new Map<string, { d: number; c: number }>();
  let td = 0, tc = 0;
  for (const e of entries) {
    for (const l of e.lines) {
      const cur = map.get(l.accountCode) ?? { d: 0, c: 0 };
      cur.d += l.debitPaisa; cur.c += l.creditPaisa;
      map.set(l.accountCode, cur);
      td += l.debitPaisa; tc += l.creditPaisa;
    }
  }
  const rupees = (p: number) => Math.round(p) / 100;
  return {
    empty: map.size === 0,
    sections: [{
      heading: "Trial balance",
      columns: [{ key: "account", label: "Account" }, { key: "debit", label: "Debit PKR", align: "right" as const }, { key: "credit", label: "Credit PKR", align: "right" as const }],
      rows: [...map.entries()].map(([code, v]) => ({ account: code, debit: rupees(v.d), credit: rupees(v.c) })),
      totalsRow: { account: "TOTALS", debit: rupees(td), credit: rupees(tc) },
      note: td === tc ? "Books are balanced (debit = credit)." : "WARNING: unbalanced entries detected.",
    }],
    meta: {},
  };
}

export async function cashFlow(orgId: string, from: string, to: string) {
  const accounts = await db.financialAccount.findMany({
    where: { orgId, deletedAt: null, kind: { in: ["CASH", "BANK"] } }, select: { id: true, name: true },
  });
  const ids = accounts.map((a) => a.id);
  const lines = ids.length
    ? await db.ledgerLine.findMany({ where: { orgId, accountId: { in: ids }, deletedAt: null, date: { gte: from, lte: to } }, orderBy: { date: "asc" } })
    : [];
  if (lines.length === 0) return { empty: true as const, sections: [] as Section[], meta: { from, to, note: "No cash movement in this period." } };

  const byMonth = new Map<string, { i: number; o: number }>();
  let ti = 0, to2 = 0;
  for (const l of lines) {
    ti += l.debitPaisa; to2 += l.creditPaisa;
    const m = l.date.slice(0, 7);
    const cur = byMonth.get(m) ?? { i: 0, o: 0 };
    cur.i += l.debitPaisa; cur.o += l.creditPaisa;
    byMonth.set(m, cur);
  }
  const rupees = (p: number) => Math.round(p) / 100;
  return {
    empty: false as const,
    sections: [{
      heading: "Cash flow summary",
      columns: [{ key: "month", label: "Month" }, { key: "in", label: "Inflow PKR", align: "right" as const }, { key: "out", label: "Outflow PKR", align: "right" as const }],
      rows: [...byMonth.entries()].sort().map(([m, v]) => ({ month: m, in: rupees(v.i), out: rupees(v.o) })),
      totalsRow: { month: "TOTAL", in: rupees(ti), out: rupees(to2) },
    }],
    meta: { from, to },
  };
}

export async function partyBalances(orgId: string, kind: "PAYABLE" | "RECEIVABLE") {
  const invoices = await db.invoice.findMany({
    where: { orgId, kind, deletedAt: null, status: { not: "CANCELLED" } },
    include: {
      supplier: { select: { name: true } },
      customer: { select: { name: true } },
    },
  });
  if (invoices.length === 0) return { empty: true as const, sections: [] as Section[], meta: { note: `No ${kind === "PAYABLE" ? "payable" : "receivable"} invoices.` } };

  const map = new Map<string, { amount: number; paid: number }>();
  for (const i of invoices) {
    const name = (kind === "PAYABLE" ? i.supplier?.name : i.customer?.name) ?? "Unknown";
    const cur = map.get(name) ?? { amount: 0, paid: 0 };
    cur.amount += i.amountPaisa;
    cur.paid += i.paidPaisa;
    map.set(name, cur);
  }
  const rupees = (p: number) => Math.round(p) / 100;
  const rows = [...map.entries()].map(([name, v]) => ({
    party: name, invoiced: rupees(v.amount), paid: rupees(v.paid), outstanding: rupees(v.amount - v.paid),
  }));
  return {
    empty: false as const,
    sections: [{
      heading: kind === "PAYABLE" ? "Supplier balances" : "Customer balances",
      columns: [
        { key: "party", label: kind === "PAYABLE" ? "Supplier" : "Customer" },
        { key: "invoiced", label: "Invoiced PKR", align: "right" as const },
        { key: "paid", label: "Paid PKR", align: "right" as const },
        { key: "outstanding", label: "Outstanding PKR", align: "right" as const },
      ],
      rows,
      totalsRow: {
        party: "TOTAL", invoiced: rows.reduce((s, r) => s + r.invoiced, 0),
        paid: rows.reduce((s, r) => s + r.paid, 0), outstanding: rows.reduce((s, r) => s + r.outstanding, 0),
      },
    }],
    meta: {},
  };
}

export async function siteComparison(orgId: string, from: string, to: string) {
  const sites = await db.site.findMany({ where: { orgId }, select: { id: true, name: true } });
  const rows: Record<string, string | number>[] = [];
  for (const s of sites) {
    const rep = await siteReport(orgId, s.id, from, to);
    if (rep.empty) {
      rows.push({ site: s.name, days: 0, trips: 0, tonnage: 0, diesel: 0, expense: 0, income: 0 });
      continue;
    }
    const t = rep.sections[0]?.totalsRow ?? {};
    rows.push({
      site: s.name, days: 0, trips: Number(t.trips ?? 0), tonnage: Number(t.tons ?? 0),
      diesel: Number(t.diesel ?? 0), expense: Number(t.expense ?? 0), income: Number(t.income ?? 0),
    });
  }
  return {
    empty: rows.every((r) => !r.trips && !r.expense && !r.income),
    sections: [{
      heading: "Site comparison",
      columns: [
        { key: "site", label: "Site" }, { key: "trips", label: "Trips", align: "right" as const },
        { key: "tonnage", label: "Tonnes", align: "right" as const }, { key: "diesel", label: "Diesel L", align: "right" as const },
        { key: "expense", label: "Expense PKR", align: "right" as const }, { key: "income", label: "Income PKR", align: "right" as const },
      ],
      rows,
    }],
    meta: { from, to },
  };
}
