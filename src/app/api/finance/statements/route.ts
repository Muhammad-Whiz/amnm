import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/finance/statements?type=income|balancesheet&siteId&from&to
// Financial statements are derived from the double-entry JOURNAL — the single
// source of truth (brief Part 7). Every figure traces to posted entries.
export async function GET(req: NextRequest) {
  const guard = await requirePermission("accounting.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const type = sp.get("type") ?? "income";
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");

  const dateRange = {
    ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
  };

  if (type === "income") {
    const entries = await db.journalEntry.findMany({
      where: { orgId: user.orgId, deletedAt: null, ...dateRange },
      include: { lines: true },
      orderBy: { date: "asc" },
      take: 5000,
    });

    // Resolve site attribution per source record (batched).
    const refIds = { Expense: new Set<string>(), Income: new Set<string>(), DailySheet: new Set<string>(), Invoice: new Set<string>() };
    for (const e of entries) {
      if (e.refId && e.refType in refIds) refIds[e.refType as keyof typeof refIds].add(e.refId);
    }
    const [exp, inc, sheets, invs] = await Promise.all([
      refIds.Expense.size ? db.expense.findMany({ where: { id: { in: [...refIds.Expense] } }, select: { id: true, siteId: true } }) : [],
      refIds.Income.size ? db.income.findMany({ where: { id: { in: [...refIds.Income] } }, select: { id: true, siteId: true } }) : [],
      refIds.DailySheet.size ? db.dailySheet.findMany({ where: { id: { in: [...refIds.DailySheet] } }, select: { id: true, siteId: true } }) : [],
      refIds.Invoice.size ? db.invoice.findMany({ where: { id: { in: [...refIds.Invoice] } }, select: { id: true, siteId: true } }) : [],
    ]);
    const siteByRef = new Map<string, string | null>();
    for (const r of [...exp, ...inc, ...sheets, ...invs]) {
      siteByRef.set(`${r.id}`, r.siteId);
    }

    let revenuePaisa = 0;
    const byCat = new Map<string, number>();
    let attributed = 0;
    for (const e of entries) {
      const site = e.refId ? siteByRef.get(e.refId) ?? null : null;
      if (siteId) {
        if (!site || site !== siteId) continue; // only attributable rows count under a site filter
      }
      attributed++;
      for (const l of e.lines) {
        if (l.accountCode === "INCOME") revenuePaisa += l.creditPaisa - l.debitPaisa;
        else if (l.accountCode.startsWith("EXPENSE:")) {
          const cat = l.accountCode.slice("EXPENSE:".length) || "Other Expenses";
          byCat.set(cat, (byCat.get(cat) ?? 0) + (l.debitPaisa - l.creditPaisa));
        }
      }
    }
    const expenseLines = [...byCat.entries()]
      .filter(([, v]) => v !== 0)
      .map(([category, totalPaisa]) => ({ category, totalPaisa }))
      .sort((a, b) => b.totalPaisa - a.totalPaisa);
    const expenseTotal = expenseLines.reduce((s, l) => s + l.totalPaisa, 0);
    return json({
      type: "income",
      figuresAreRecorded: true,
      source: "journal",
      revenuePaisa,
      expenseLines,
      expenseTotalPaisa: expenseTotal,
      netPaisa: revenuePaisa - expenseTotal,
      entriesCounted: attributed,
      note: "Derived from posted journal entries — revenue = INCOME credits, expenses = EXPENSE debits.",
    });
  }

  if (type === "balancesheet") {
    const accounts = await db.financialAccount.findMany({
      where: { orgId: user.orgId, deletedAt: null },
    });
    let cash = 0;
    let bank = 0;
    for (const a of accounts) {
      const agg = await db.ledgerLine.aggregate({
        where: { orgId: user.orgId, accountId: a.id, deletedAt: null },
        _sum: { debitPaisa: true, creditPaisa: true },
      });
      const bal = a.openingBalancePaisa + (agg._sum.debitPaisa ?? 0) - (agg._sum.creditPaisa ?? 0);
      if (a.kind === "CASH") cash += bal;
      else bank += bal;
    }

    // AR / AP net balances straight from the books.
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
    const receivables = (arAgg._sum.debitPaisa ?? 0) - (arAgg._sum.creditPaisa ?? 0);
    const payables = (apAgg._sum.creditPaisa ?? 0) - (apAgg._sum.debitPaisa ?? 0);

    return json({
      type: "balance-sheet",
      figuresAreRecorded: true,
      assets: { cashPaisa: cash, bankPaisa: bank, receivablesPaisa: receivables, totalPaisa: cash + bank + receivables },
      liabilities: { payablesPaisa: payables },
      note: "Cash/bank from ledger lines; AR and AP are the net balances of their control accounts in the journal.",
    });
  }

  return fail("type must be income or balancesheet");
}
