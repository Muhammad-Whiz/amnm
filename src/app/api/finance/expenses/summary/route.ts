import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/finance/expenses/summary?siteId&from&to&groupBy=category|method|day|site
export async function GET(req: NextRequest) {
  const guard = await requirePermission("expenses.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");
  const groupBy = sp.get("groupBy") ?? "category";

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const expenses = await db.expense.findMany({
    where: {
      orgId: user.orgId,
      deletedAt: null,
      status: "APPROVED",
      siteId: siteId ? siteId : { in: siteIds },
      ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    },
    select: { amountPaisa: true, category: true, method: true, date: true, siteId: true },
  });

  const buckets = new Map<string, number>();
  for (const e of expenses) {
    const key =
      groupBy === "method" ? e.method
      : groupBy === "day" ? e.date
      : groupBy === "site" ? e.siteId
      : e.category;
    buckets.set(key, (buckets.get(key) ?? 0) + e.amountPaisa);
  }

  return json({
    groupBy,
    totalPaisa: expenses.reduce((s, e) => s + e.amountPaisa, 0),
    count: expenses.length,
    groups: [...buckets.entries()]
      .map(([key, totalPaisa]) => ({ key, totalPaisa }))
      .sort((a, b) => b.totalPaisa - a.totalPaisa),
  });
}
