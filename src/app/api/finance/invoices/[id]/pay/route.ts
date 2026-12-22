import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";
import { postJournal, recomputeInvoiceStatus } from "@/lib/accounting";

export const dynamic = "force-dynamic";

// POST /api/finance/invoices/[id]/pay — record a payment against an invoice
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await params;

  const invoice = await db.invoice.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!invoice) return fail("Not found", 404);
  if (invoice.status === "CANCELLED") return fail("Invoice is cancelled", 409);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const amountPaisa = Math.round(Number(body.amountPaisa ?? 0));
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("amount must be positive");

  const remaining = invoice.amountPaisa - invoice.paidPaisa;
  if (amountPaisa > remaining) {
    return fail(`Payment exceeds remaining balance (${remaining} paisa)`, 409);
  }

  const date = body.date && /^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) ? String(body.date) : new Date().toISOString().slice(0, 10);
  const method = String(body.method ?? "CASH").toUpperCase().slice(0, 30);

  const updated = await db.$transaction(async (tx) => {
    const inv = await tx.invoice.update({
      where: { id },
      data: { paidPaisa: { increment: amountPaisa } },
    });
    const status = recomputeInvoiceStatus(inv.amountPaisa, inv.paidPaisa);
    await tx.invoice.update({ where: { id }, data: { status } });

    // Balanced posting: PAYABLE → debit AP, credit cash/bank
    //                 RECEIVABLE → debit cash/bank, credit AR
    const acc = body.accountId
      ? await tx.financialAccount.findFirst({ where: { id: String(body.accountId), orgId: user.orgId } })
      : await tx.financialAccount.findFirst({
          where: { orgId: user.orgId, kind: /bank|cheque/i.test(method) ? "BANK" : "CASH", active: true, deletedAt: null },
          orderBy: { createdAt: "asc" },
        });
    if (!acc) throw new Error("No cash/bank account available");
    const cashCode = acc.kind === "BANK" ? `BANK:${acc.id}` : "CASH";

    await postJournal(tx, {
      orgId: user.orgId,
      date,
      memo: `${invoice.kind === "PAYABLE" ? "Supplier payment" : "Customer receipt"} — ${invoice.number || invoice.id.slice(0, 8)}`,
      refType: "Invoice",
      refId: invoice.id,
      enteredById: user.id,
      lines:
        invoice.kind === "PAYABLE"
          ? [
              { accountCode: "AP", debitPaisa: amountPaisa },
              { accountCode: cashCode, accountId: acc.id, creditPaisa: amountPaisa },
            ]
          : [
              { accountCode: cashCode, accountId: acc.id, debitPaisa: amountPaisa },
              { accountCode: "AR", creditPaisa: amountPaisa },
            ],
    });

    return tx.invoice.findUnique({ where: { id } });
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId: invoice.siteId,
    action: "invoice.payment", entityType: "Invoice", entityId: id,
    meta: { amountPaisa, method },
  });

  return json({ invoice: updated });
}
