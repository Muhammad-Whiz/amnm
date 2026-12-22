import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import { voidJournalForRef } from "@/lib/accounting";
import { minutesBetween } from "@/lib/money";
import { sheetTotals, clampInt } from "@/lib/ops";

export const dynamic = "force-dynamic";

// GET /api/ops/sheets/[id] — one sheet with logs
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await params;

  const sheet = await db.dailySheet.findUnique({
    where: { id },
    include: { excavatorLogs: true, dumperLogs: true, site: { select: { name: true } } },
  });
  if (!sheet || sheet.orgId !== user.orgId || sheet.deletedAt) return fail("Not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(sheet.siteId)) return fail("Not found", 404);

  return json({ sheet: { ...sheet, totals: sheetTotals(sheet) } });
}

// PATCH /api/ops/sheets/[id] — replace header fields + logs (versioned)
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePermission("sheets.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await params;

  const existing = await db.dailySheet.findUnique({
    where: { id },
    include: { excavatorLogs: true, dumperLogs: true },
  });
  if (!existing || existing.orgId !== user.orgId || existing.deletedAt) return fail("Not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(existing.siteId)) return fail("Not found", 404);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  if (existing.status === "APPROVED") {
    const canEdit = user.isSupreme || user.rolePermissions.includes("sheets.approve");
    if (!canEdit) return fail("Sheet is approved — approval permission required to edit", 403);
  }

  await snapshotVersion({ entityType: "DailySheet", entityId: id, data: existing, actorId: user.id });

  const date = body.date !== undefined ? String(body.date) : existing.date;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date must be yyyy-mm-dd");
  const shift = body.shift !== undefined
    ? (["DAY", "NIGHT"].includes(String(body.shift)) ? String(body.shift) : existing.shift)
    : existing.shift;

  // Effective rates for (possibly new) date
  const rates = await db.rateConfig.findMany({
    where: { siteId: existing.siteId, effectiveFrom: { lte: new Date(`${date}T00:00:00`) } },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });
  const rateFor = (type: string, fb: number) =>
    rates.find((r) => r.type === type)?.amountPaisa ?? fb;

  const excavators = Array.isArray(body.excavators) ? body.excavators : null;
  const dumpers = Array.isArray(body.dumpers) ? body.dumpers : null;

  const header: Record<string, unknown> = {
    date,
    shift,
    revision: { increment: 1 },
    fariqAwal: body.fariqAwal !== undefined ? String(body.fariqAwal ?? "").slice(0, 80) : undefined,
    fariqDom: body.fariqDom !== undefined ? String(body.fariqDom ?? "").slice(0, 80) : undefined,
    supervisor: body.supervisor !== undefined ? String(body.supervisor ?? "").slice(0, 80) : undefined,
    operatorSign: body.operatorSign !== undefined ? String(body.operatorSign ?? "").slice(0, 80) : undefined,
    notes: body.notes !== undefined ? String(body.notes ?? "").slice(0, 1000) : undefined,
  };
  Object.keys(header).forEach((k) => header[k] === undefined && delete header[k]);

  const sheet = await db.$transaction(async (tx) => {
    if (excavators) {
      await tx.excavatorLog.deleteMany({ where: { sheetId: id } });
      await tx.excavatorLog.createMany({
        data: excavators.map((e: Record<string, unknown>, i: number) => {
          const startTime = String(e.startTime ?? "");
          const closeTime = String(e.closeTime ?? "");
          return {
            sheetId: id,
            machineId: e.machineId ? String(e.machineId) : null,
            machineCode: String(e.machineCode ?? "").slice(0, 40),
            operatorName: String(e.operatorName ?? "").slice(0, 80),
            startTime,
            closeTime,
            totalMinutes: minutesBetween(startTime, closeTime),
            dieselLtr: clampInt(e.dieselLtr, 0, 100_000),
            breakdownMinutes: clampInt(e.breakdownMinutes, 0, 1440),
            workType: e.workType === "CUTTING" ? "CUTTING" : "LOADING",
            remarks: String(e.remarks ?? "").slice(0, 300),
            sortOrder: i,
          };
        }),
      });
    }
    if (dumpers) {
      await tx.dumperLog.deleteMany({ where: { sheetId: id } });
      await tx.dumperLog.createMany({
        data: dumpers.map((d: Record<string, unknown>, i: number) => {
          const trips = clampInt(d.trips, 0, 1_000);
          const rentRatePaisa = rateFor("RENT", 200_000);
          const challanRatePaisa = rateFor("CHALLAN", 35_000);
          return {
            sheetId: id,
            truckId: d.truckId ? String(d.truckId) : null,
            truckNumber: String(d.truckNumber ?? "").slice(0, 40),
            driverName: String(d.driverName ?? "").slice(0, 80),
            trips,
            timeIn: String(d.timeIn ?? "").slice(0, 5),
            timeOut: String(d.timeOut ?? "").slice(0, 5),
            tonnageTons: clampInt(d.tonnageTons, 0, 100_000),
            rentRatePaisa,
            challanRatePaisa,
            rentTotalPaisa: trips * rentRatePaisa,
            challanTotalPaisa: trips * challanRatePaisa,
            grandTotalPaisa: trips * (rentRatePaisa + challanRatePaisa),
            sortOrder: i,
          };
        }),
      });
    }
    return tx.dailySheet.update({
      where: { id },
      data: header,
      include: { excavatorLogs: true, dumperLogs: true },
    });
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId: sheet.siteId,
    action: "sheet.update", entityType: "DailySheet", entityId: id,
    meta: { revision: sheet.revision },
  });

  return json({ sheet: { ...sheet, totals: sheetTotals(sheet) } });
}

// DELETE /api/ops/sheets/[id] — soft delete
export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePermission("sheets.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await params;

  const existing = await db.dailySheet.findUnique({ where: { id } });
  if (!existing || existing.orgId !== user.orgId || existing.deletedAt) return fail("Not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(existing.siteId)) return fail("Not found", 404);

  await snapshotVersion({ entityType: "DailySheet", entityId: id, data: existing, actorId: user.id });
  await db.$transaction(async (tx) => {
    await tx.dailySheet.update({ where: { id }, data: { deletedAt: new Date() } });
    // Void the approval accrual if this sheet was approved (books stay true)
    await voidJournalForRef(tx, "DailySheet", id);
  });
  await audit({
    orgId: user.orgId, actorId: user.id, siteId: existing.siteId,
    action: "sheet.delete", entityType: "DailySheet", entityId: id,
  });
  return json({ ok: true });
}
