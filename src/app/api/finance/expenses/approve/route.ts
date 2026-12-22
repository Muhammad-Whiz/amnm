import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";
import { postExpenseJournal } from "@/lib/accounting";

export const dynamic = "force-dynamic";

// POST /api/finance/expenses/approve?id=…  — approve a pending expense
// Approval is the moment the spend hits the books (Dr expense / Cr cash-bank).
export async function POST(req: NextRequest) {
  const guard = await requirePermission("expenses.approve");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const expense = await db.expense.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!expense) return fail("Not found", 404);
  if (expense.status === "APPROVED") return fail("Already approved", 409);

  const updated = await db.$transaction(async (tx) => {
    const row = await tx.expense.update({
      where: { id },
      data: { status: "APPROVED", approvedById: user.id },
    });
    await postExpenseJournal(tx, { ...row, accountId: null });
    return row;
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId: expense.siteId,
    action: "expense.approve", entityType: "Expense", entityId: id,
    meta: { amountPaisa: expense.amountPaisa, category: expense.category },
  });
  return json({ expense: updated });
}
