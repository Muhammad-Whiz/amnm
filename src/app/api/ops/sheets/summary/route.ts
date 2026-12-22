import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requirePermission } from "@/lib/api-auth";
import { sheetTotals } from "@/lib/ops";

export const dynamic = "force-dynamic";

// GET /api/ops/sheets/summary?siteId&from&to — aggregate totals (dashboard/reports)
export async function GET(req: NextRequest) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const where: Record<string, unknown> = {
    orgId: user.orgId,
    deletedAt: null,
    siteId: siteId ? siteId : { in: siteIds },
  };
  if (from || to) where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };

  const sheets = await db.dailySheet.findMany({
    where,
    include: { excavatorLogs: true, dumperLogs: true },
  });

  const totals = {
    sheetCount: sheets.length,
    excavatorMinutes: 0, breakdownMinutes: 0, dieselLtr: 0,
    trips: 0, tonnageTons: 0, rentPaisa: 0, challanPaisa: 0, grandPaisa: 0,
  };
  for (const s of sheets) {
    const t = sheetTotals(s);
    totals.excavatorMinutes += t.excavatorMinutes;
    totals.breakdownMinutes += t.breakdownMinutes;
    totals.dieselLtr += t.dieselLtr;
    totals.trips += t.trips;
    totals.tonnageTons += t.tonnageTons;
    totals.rentPaisa += t.rentPaisa;
    totals.challanPaisa += t.challanPaisa;
    totals.grandPaisa += t.grandPaisa;
  }

  return json({ totals });
}
