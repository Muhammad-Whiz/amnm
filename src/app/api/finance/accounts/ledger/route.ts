import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/finance/accounts/ledger?accountId&from&to — ledger + running balance
// GET /api/finance/accounts/ledger?statement=trial|cashflow&from&to
export async function GET(req: NextRequest) {
  const guard = await requirePermission("accounting.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const statement = sp.get("statement");
  const from = sp.get("from");
  const to = sp.get("to");
  const range = {
    ...(from || to
      ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } }
      : {}),
  };

  if (statement === "trial") {
    const entries = await db.journalEntry.findMany({
      where: { orgId: user.orgId, deletedAt: null },
      select: { id: true, lines: { select: { accountCode: true, debitPaisa: true, creditPaisa: true } } },
    });
    const map = new Map<string, { debitPaisa: number; creditPaisa: number }>();
    let totalDebit = 0;
    let totalCredit = 0;
    for (const e of entries) {
      for (const l of e.lines) {
        const cur = map.get(l.accountCode) ?? { debitPaisa: 0, creditPaisa: 0 };
        cur.debitPaisa += l.debitPaisa;
        cur.creditPaisa += l.creditPaisa;
        map.set(l.accountCode, cur);
        totalDebit += l.debitPaisa;
        totalCredit += l.creditPaisa;
      }
    }
    return json({
      statement: "trial",
      lines: [...map.entries()].map(([code, v]) => ({ accountCode: code, ...v })),
      totals: { debitPaisa: totalDebit, creditPaisa: totalCredit, balanced: totalDebit === totalCredit },
    });
  }

  if (statement === "cashflow") {
    const accounts = await db.financialAccount.findMany({
      where: { orgId: user.orgId, deletedAt: null, kind: { in: ["CASH", "BANK"] } },
      select: { id: true },
    });
    const ids = accounts.map((a) => a.id);
    const lines = ids.length
      ? await db.ledgerLine.findMany({
          where: { orgId: user.orgId, accountId: { in: ids }, deletedAt: null, ...range },
          orderBy: { date: "asc" },
        })
      : [];
    let inflow = 0;
    let outflow = 0;
    const byMonth = new Map<string, { inPaisa: number; outPaisa: number }>();
    for (const l of lines) {
      inflow += l.debitPaisa;
      outflow += l.creditPaisa;
      const month = l.date.slice(0, 7);
      const cur = byMonth.get(month) ?? { inPaisa: 0, outPaisa: 0 };
      if (l.debitPaisa) cur.inPaisa += l.debitPaisa;
      if (l.creditPaisa) cur.outPaisa += l.creditPaisa;
      byMonth.set(month, cur);
    }
    return json({
      statement: "cashflow",
      inflowPaisa: inflow,
      outflowPaisa: outflow,
      netPaisa: inflow - outflow,
      byMonth: [...byMonth.entries()].map(([month, v]) => ({ month, ...v })).sort((a, b) => a.month.localeCompare(b.month)),
    });
  }

  const accountId = sp.get("accountId");
  if (!accountId) return fail("accountId or statement required");
  const account = await db.financialAccount.findFirst({ where: { id: accountId, orgId: user.orgId } });
  if (!account) return fail("Account not found", 404);

  const lines = await db.ledgerLine.findMany({
    where: { orgId: user.orgId, accountId, deletedAt: null, ...range },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    take: 500,
  });

  let running = account.openingBalancePaisa;
  const withRunning = lines.map((l) => {
    running += l.debitPaisa - l.creditPaisa;
    return { ...l, runningBalancePaisa: running };
  });

  return json({ account, lines: withRunning, closingBalancePaisa: running });
}
