import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { json, requireUser } from "@/lib/api-auth";
import { sheetTotals } from "@/lib/ops";
import { recomputeInvoiceStatus } from "@/lib/accounting";
import { todayISO } from "@/lib/money";

export const dynamic = "force-dynamic";

// GET /api/dashboard?siteId&from&to&shift — executive KPIs from REAL records
export async function GET(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from") ?? todayISO();
  const to = sp.get("to") ?? todayISO();
  const shift = sp.get("shift");

  const sites = await db.site.findMany({
    where: user.isSupreme
      ? { orgId: user.orgId, status: "ACTIVE" }
      : { orgId: user.orgId, status: "ACTIVE", id: { in: user.siteIds } },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, isDefault: true },
  });

  const scopeIds = siteId ? [siteId] : sites.map((s) => s.id);
  const inScope = siteId
    ? user.isSupreme || user.siteIds.includes(siteId)
    : true;

  const empty = {
    sites: sites.length,
    sheetsToday: 0,
    excavatorMinutes: 0,
    breakdownMinutes: 0,
    dieselLtr: 0,
    trips: 0,
    tonnageTons: 0,
    rentPaisa: 0,
    challanPaisa: 0,
    sheetGrandPaisa: 0,
    expensesTodayPaisa: 0,
    revenuePeriodPaisa: 0,
    expensesPeriodPaisa: 0,
    receivablesPaisa: 0,
    payablesPaisa: 0,
    cashPaisa: 0,
    bankPaisa: 0,
    pendingApprovals: 0,
  };

  if (!inScope || scopeIds.length === 0) {
    return json({ period: { from, to }, kpis: empty, sites });
  }

  // Operations (period)
  const sheetWhere = {
    orgId: user.orgId,
    deletedAt: null,
    siteId: { in: scopeIds },
    date: { gte: from, lte: to },
    ...(shift && ["DAY", "NIGHT"].includes(shift) ? { shift } : {}),
  };
  const sheets = await db.dailySheet.findMany({
    where: sheetWhere,
    include: { excavatorLogs: true, dumperLogs: true },
  });

  const kpis = { ...empty };
  kpis.sheetsToday = sheets.length;
  for (const s of sheets) {
    const t = sheetTotals(s);
    kpis.excavatorMinutes += t.excavatorMinutes;
    kpis.breakdownMinutes += t.breakdownMinutes;
    kpis.dieselLtr += t.dieselLtr;
    kpis.trips += t.trips;
    kpis.tonnageTons += t.tonnageTons;
    kpis.rentPaisa += t.rentPaisa;
    kpis.challanPaisa += t.challanPaisa;
    kpis.sheetGrandPaisa += t.grandPaisa;
  }

  // Expenses today (all scopes in period)
  const expensesToday = await db.expense.findMany({
    where: { orgId: user.orgId, deletedAt: null, status: "APPROVED", siteId: { in: scopeIds }, date: { gte: from, lte: to } },
    select: { amountPaisa: true },
  });
  kpis.expensesTodayPaisa = expensesToday.reduce((s, e) => s + e.amountPaisa, 0);

  // Revenue & expenses over the period
  const [incomes, expenses] = await Promise.all([
    db.income.findMany({ where: { orgId: user.orgId, deletedAt: null, siteId: { in: scopeIds }, date: { gte: from, lte: to } }, select: { amountPaisa: true } }),
    db.expense.findMany({ where: { orgId: user.orgId, deletedAt: null, status: "APPROVED", siteId: { in: scopeIds }, date: { gte: from, lte: to } }, select: { amountPaisa: true } }),
  ]);
  kpis.revenuePeriodPaisa = incomes.reduce((s, i) => s + i.amountPaisa, 0);
  kpis.expensesPeriodPaisa = expenses.reduce((s, e) => s + e.amountPaisa, 0);

  // Invoices outstanding (org-wide — money positions don't mix operational sites)
  const invoices = await db.invoice.findMany({
    where: { orgId: user.orgId, deletedAt: null, status: { not: "CANCELLED" } },
    select: { kind: true, amountPaisa: true, paidPaisa: true, dueDate: true },
  });
  let ar = 0;
  let ap = 0;
  for (const i of invoices) {
    const remaining = Math.max(0, i.amountPaisa - i.paidPaisa);
    if (recomputeInvoiceStatus(i.amountPaisa, i.paidPaisa) === "PAID") continue;
    if (i.kind === "RECEIVABLE") ar += remaining;
    else ap += remaining;
  }
  // AR/AP control-account nets from the books (includes sheet accruals) —
  // positions must agree with the trial balance (brief Part 7+8).
  const [arAgg, apAgg] = await Promise.all([
    db.journalLine.aggregate({
      where: { accountCode: "AR", entry: { orgId: user.orgId, deletedAt: null } },
      _sum: { debitPaisa: true, creditPaisa: true },
    }),
    db.journalLine.aggregate({
      where: { accountCode: "AP", entry: { orgId: user.orgId, deletedAt: null } },
      _sum: { debitPaisa: true, creditPaisa: true },
    }),
  ]);
  const arNet = (arAgg._sum.debitPaisa ?? 0) - (arAgg._sum.creditPaisa ?? 0);
  const apNet = (apAgg._sum.creditPaisa ?? 0) - (apAgg._sum.debitPaisa ?? 0);
  kpis.receivablesPaisa = Math.max(ar, arNet);
  kpis.payablesPaisa = Math.max(ap, apNet);

  // Cash & bank balances
  const accounts = await db.financialAccount.findMany({
    where: { orgId: user.orgId, deletedAt: null, active: true },
    select: { id: true, kind: true, openingBalancePaisa: true },
  });
  const ledgerAgg = await db.ledgerLine.groupBy({
    by: ["accountId"],
    where: { orgId: user.orgId, deletedAt: null },
    _sum: { debitPaisa: true, creditPaisa: true },
  });
  const balMap = new Map(ledgerAgg.map((r) => [r.accountId, r._sum]));
  for (const a of accounts) {
    const sums = balMap.get(a.id);
    const bal = a.openingBalancePaisa + (sums?.debitPaisa ?? 0) - (sums?.creditPaisa ?? 0);
    if (a.kind === "CASH") kpis.cashPaisa += bal;
    else kpis.bankPaisa += bal;
  }

  // Pending approvals (sheets SUBMITTED + expenses PENDING)
  const [pendingSheets, pendingExpenses] = await Promise.all([
    db.dailySheet.count({ where: { orgId: user.orgId, deletedAt: null, status: "SUBMITTED", siteId: { in: scopeIds } } }),
    db.expense.count({ where: { orgId: user.orgId, deletedAt: null, status: "PENDING", siteId: { in: scopeIds } } }),
  ]);
  kpis.pendingApprovals = pendingSheets + pendingExpenses;

  // Alerts: overdue invoices count
  const today = todayISO();
  const alerts = {
    overdueInvoices: invoices.filter(
      (i) =>
        i.dueDate &&
        i.dueDate < today &&
        recomputeInvoiceStatus(i.amountPaisa, i.paidPaisa) !== "PAID"
    ).length,
    pendingApprovals: kpis.pendingApprovals,
  };

  return json({ period: { from, to, shift }, kpis, alerts, sites });
}
