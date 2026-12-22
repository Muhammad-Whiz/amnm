import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";
import { postSheetJournal } from "@/lib/accounting";
import { sheetTotals } from "@/lib/ops";

export const dynamic = "force-dynamic";

// POST /api/ops/sheets/[id]/approve — approve a submitted sheet
// Atomically flips status AND posts the double-entry accrual
// (Dr Dumper Rent + Dr Dumper Challan / Cr AP — brief Part 7).
export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePermission("sheets.approve");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await params;

  const sheet = await db.dailySheet.findUnique({
    where: { id },
    include: { excavatorLogs: true, dumperLogs: true, site: { select: { name: true } } },
  });
  if (!sheet || sheet.orgId !== user.orgId || sheet.deletedAt) return fail("Not found", 404);
  if (!user.isSupreme && !user.siteIds.includes(sheet.siteId)) return fail("Not found", 404);
  if (sheet.status === "APPROVED") return fail("Sheet is already approved", 409);

  const totals = sheetTotals(sheet);

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.dailySheet.update({
      where: { id },
      data: { status: "APPROVED", approvedById: user.id, approvedAt: new Date() },
    });
    await postSheetJournal(tx, {
      orgId: sheet.orgId,
      date: sheet.date,
      id: sheet.id,
      enteredById: user.id,
      rentPaisa: totals.rentPaisa,
      challanPaisa: totals.challanPaisa,
      label: `${sheet.date} ${sheet.shift} · ${sheet.site?.name ?? ""}`.trim(),
    });
    return row;
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId: sheet.siteId,
    action: "sheet.approve", entityType: "DailySheet", entityId: id,
    meta: { rentPaisa: totals.rentPaisa, challanPaisa: totals.challanPaisa },
  });
  return json({ sheet: updated });
}
