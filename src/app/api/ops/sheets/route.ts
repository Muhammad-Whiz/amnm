import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";
import { minutesBetween } from "@/lib/money";
import { sheetTotals, clampInt } from "@/lib/ops";
import { recordConflict } from "@/lib/sync-conflicts";

export const dynamic = "force-dynamic";

// GET /api/ops/sheets — list with filters
export async function GET(req: NextRequest) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const from = sp.get("from");
  const to = sp.get("to");
  const shift = sp.get("shift");
  const status = sp.get("status");
  const q = sp.get("q");

  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const where: Record<string, unknown> = {
    orgId: user.orgId,
    deletedAt: null,
    siteId: siteId ? siteId : { in: siteIds },
  };
  if (from || to) {
    where.date = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  }
  if (shift && ["DAY", "NIGHT"].includes(shift)) where.shift = shift;
  if (status && ["DRAFT", "SUBMITTED", "APPROVED"].includes(status)) where.status = status;
  if (q) {
    where.OR = [
      { notes: { contains: q } },
      { excavatorLogs: { some: { OR: [{ machineCode: { contains: q } }, { operatorName: { contains: q } }] } } },
      { dumperLogs: { some: { OR: [{ truckNumber: { contains: q } }, { driverName: { contains: q } }] } } },
    ];
  }

  const sheets = await db.dailySheet.findMany({
    where,
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { excavatorLogs: true, dumperLogs: true, site: { select: { name: true } } },
  });

  // Attach computed totals
  const items = sheets.map((s) => ({ ...s, totals: sheetTotals(s) }));
  return json({ items });
}

// POST /api/ops/sheets — create (server-side math, idempotent via clientUuid)
export async function POST(req: NextRequest) {
  const guard = await requirePermission("sheets.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const siteId = String(body.siteId ?? "");
  const date = String(body.date ?? "");
  const shift = ["DAY", "NIGHT"].includes(String(body.shift)) ? String(body.shift) : "DAY";
  const clientUuid = body.clientUuid ? String(body.clientUuid) : null;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date must be yyyy-mm-dd");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(siteId)) return fail("Site not assigned to you", 403);

  // Idempotency (brief Part 11) — divergent replays become durable conflicts
  if (clientUuid) {
    const existing = await db.dailySheet.findUnique({ where: { clientUuid } });
    if (existing) {
      const differs = date !== existing.date || shift !== existing.shift || siteId !== existing.siteId;
      if (differs) {
        await recordConflict(db, {
          orgId: user.orgId,
          entityType: "DailySheet",
          clientUuid,
          serverId: existing.id,
          incoming: { date, shift, siteId },
          existing: { date: existing.date, shift: existing.shift, siteId: existing.siteId },
        });
        return json({ sheet: existing, idempotent: true, conflict: true });
      }
      return json({ sheet: existing, idempotent: true });
    }
  }
  const dup = await db.dailySheet.findFirst({ where: { siteId, date, shift, deletedAt: null } });
  if (dup) return fail(`A ${shift} sheet already exists for ${date} at this site`, 409, { sheetId: dup.id });

  // Effective rates for the sheet date
  const rates = await db.rateConfig.findMany({
    where: { siteId, effectiveFrom: { lte: new Date(`${date}T00:00:00`) } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  const rateFor = (type: string, fb: number) =>
    rates.find((r) => r.type === type)?.amountPaisa ?? fb;

  const excavators = Array.isArray(body.excavators) ? body.excavators : [];
  const dumpers = Array.isArray(body.dumpers) ? body.dumpers : [];
  if (excavators.length > 60 || dumpers.length > 80) return fail("Too many rows");

  const excavatorData = excavators.map((e: Record<string, unknown>, i: number) => {
    const startTime = String(e.startTime ?? "");
    const closeTime = String(e.closeTime ?? "");
    return {
      machineId: e.machineId ? String(e.machineId) : null,
      machineCode: String(e.machineCode ?? "").slice(0, 40),
      operatorName: String(e.operatorName ?? "").slice(0, 80),
      startTime,
      closeTime,
      totalMinutes: minutesBetween(startTime, closeTime), // overnight-safe (server)
      dieselLtr: clampInt(e.dieselLtr, 0, 100_000),
      breakdownMinutes: clampInt(e.breakdownMinutes, 0, 1440),
      workType: e.workType === "CUTTING" ? "CUTTING" : "LOADING",
      remarks: String(e.remarks ?? "").slice(0, 300),
      sortOrder: i,
    };
  });

  const dumperData = dumpers.map((d: Record<string, unknown>, i: number) => {
    const trips = clampInt(d.trips, 0, 1_000);
    const rentRatePaisa = rateFor("RENT", 200_000);
    const challanRatePaisa = rateFor("CHALLAN", 35_000);
    return {
      truckId: d.truckId ? String(d.truckId) : null,
      truckNumber: String(d.truckNumber ?? "").slice(0, 40),
      driverName: String(d.driverName ?? "").slice(0, 80),
      trips,
      timeIn: String(d.timeIn ?? "").slice(0, 5),
      timeOut: String(d.timeOut ?? "").slice(0, 5),
      tonnageTons: clampInt(d.tonnageTons, 0, 100_000),
      rentRatePaisa,
      challanRatePaisa,
      rentTotalPaisa: trips * rentRatePaisa,        // trips × rent (server)
      challanTotalPaisa: trips * challanRatePaisa,  // trips × challan (server)
      grandTotalPaisa: trips * (rentRatePaisa + challanRatePaisa),
      sortOrder: i,
    };
  });

  const sheet = await db.dailySheet.create({
    data: {
      orgId: user.orgId,
      siteId,
      date,
      shift,
      status: "SUBMITTED",
      clientUuid,
      fariqAwal: String(body.fariqAwal ?? "").slice(0, 80),
      fariqDom: String(body.fariqDom ?? "").slice(0, 80),
      supervisor: String(body.supervisor ?? "").slice(0, 80),
      operatorSign: String(body.operatorSign ?? "").slice(0, 80),
      notes: String(body.notes ?? "").slice(0, 1000),
      enteredById: user.id,
      excavatorLogs: { create: excavatorData },
      dumperLogs: { create: dumperData },
    },
    include: { excavatorLogs: true, dumperLogs: true },
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId,
    action: "sheet.create", entityType: "DailySheet", entityId: sheet.id,
    meta: { date, shift, excavators: excavatorData.length, dumpers: dumperData.length },
  });

  return json({ sheet: { ...sheet, totals: sheetTotals(sheet) } }, 201);
}
