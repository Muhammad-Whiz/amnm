import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";
import { sheetTotals } from "@/lib/ops";
import { recomputeInvoiceStatus } from "@/lib/accounting";

export const dynamic = "force-dynamic";

// GET /api/history?q&type&siteId&from&to — unified searchable record feed
// Types: sheets | expenses | income | invoices | journal
export async function GET(req: NextRequest) {
  const guard = await requirePermission("history.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const q = sp.get("q");
  const from = sp.get("from");
  const to = sp.get("to");
  const siteId = sp.get("siteId");

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;
  const siteWhere = siteId ? siteId : { in: siteIds };

  const dateRange = from || to ? { gte: from ?? undefined, lte: to ?? undefined } : undefined;

  // Sheets
  const sheets = await db.dailySheet.findMany({
    where: {
      orgId: user.orgId, deletedAt: null, siteId: siteWhere,
      ...(dateRange ? { date: dateRange } : {}),
      ...(q ? { OR: [{ notes: { contains: q } }, { supervisor: { contains: q } }] } : {}),
    },
    orderBy: { date: "desc" },
    take: 60,
    include: { excavatorLogs: true, dumperLogs: true, site: { select: { name: true } } },
  });

  // Expenses
  const expenses = await db.expense.findMany({
    where: {
      orgId: user.orgId, deletedAt: null, siteId: siteWhere,
      ...(dateRange ? { date: dateRange } : {}),
      ...(q ? { OR: [{ paidTo: { contains: q } }, { description: { contains: q } }, { reference: { contains: q } }] } : {}),
    },
    orderBy: { date: "desc" },
    take: 60,
    include: { site: { select: { name: true } } },
  });

  // Income
  const incomes = await db.income.findMany({
    where: {
      orgId: user.orgId, deletedAt: null, siteId: siteWhere,
      ...(dateRange ? { date: dateRange } : {}),
      ...(q ? { OR: [{ customerName: { contains: q } }, { description: { contains: q } }] } : {}),
    },
    orderBy: { date: "desc" },
    take: 60,
    include: { site: { select: { name: true } } },
  });

  // Journal
  const diary = await db.journalDiary.findMany({
    where: {
      orgId: user.orgId, deletedAt: null, siteId: siteWhere,
      ...(dateRange ? { date: dateRange } : {}),
      ...(q ? { text: { contains: q } } : {}),
    },
    orderBy: { date: "desc" },
    take: 40,
    include: { site: { select: { name: true } } },
  });

  // Unified feed
  type Feed = { id: string; kind: string; date: string; title: string; sub: string; amountPaisa: number | null; refId: string };
  const feed: Feed[] = [];

  for (const s of sheets) {
    const t = sheetTotals(s);
    feed.push({
      id: `sheet-${s.id}`, kind: "sheet", date: s.date,
      title: `${s.shift === "NIGHT" ? "Night" : "Day"} sheet — ${s.site.name}`,
      sub: `${s.excavatorLogs.length} excavators · ${s.dumperLogs.length} dumpers · ${t.trips} trips`,
      amountPaisa: t.grandPaisa, refId: s.id,
    });
  }
  for (const e of expenses) {
    feed.push({
      id: `expense-${e.id}`, kind: "expense", date: e.date,
      title: `Expense — ${e.category}`,
      sub: `${e.paidTo || "—"}${e.description ? ` · ${e.description.slice(0, 60)}` : ""}`,
      amountPaisa: e.amountPaisa, refId: e.id,
    });
  }
  for (const i of incomes) {
    feed.push({
      id: `income-${i.id}`, kind: "income", date: i.date,
      title: `Income${i.customerName ? ` — ${i.customerName}` : ""}`,
      sub: i.description.slice(0, 60), amountPaisa: i.amountPaisa, refId: i.id,
    });
  }
  for (const d of diary) {
    feed.push({
      id: `journal-${d.id}`, kind: "journal", date: d.date,
      title: `Journal — ${d.site.name}`,
      sub: d.text.slice(0, 70), amountPaisa: null, refId: d.id,
    });
  }

  feed.sort((a, b) => b.date.localeCompare(a.date));

  // Invoice outstanding summary for the header
  const invoices = await db.invoice.findMany({
    where: { orgId: user.orgId, deletedAt: null, status: { not: "CANCELLED" } },
    select: { kind: true, amountPaisa: true, paidPaisa: true },
  });
  let ar = 0;
  let ap = 0;
  for (const i of invoices) {
    if (recomputeInvoiceStatus(i.amountPaisa, i.paidPaisa) === "PAID") continue;
    const rem = Math.max(0, i.amountPaisa - i.paidPaisa);
    if (i.kind === "RECEIVABLE") ar += rem; else ap += rem;
  }

  return json({ feed: feed.slice(0, 150), balances: { receivablesPaisa: ar, payablesPaisa: ap } });
}
