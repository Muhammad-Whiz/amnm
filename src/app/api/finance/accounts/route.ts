import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, snapshotVersion } from "@/lib/api-auth";
import { accountBalance, postJournal } from "@/lib/accounting";

export const dynamic = "force-dynamic";

// GET /api/finance/accounts — cash & bank accounts with live balances
export async function GET() {
  const guard = await requirePermission("accounting.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const accounts = await db.financialAccount.findMany({
    where: { orgId: user.orgId, deletedAt: null },
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
  });

  const items = await Promise.all(
    accounts.map(async (a) => ({
      ...a,
      balancePaisa: await accountBalance(user.orgId, a.id, a.openingBalancePaisa),
    }))
  );

  return json({
    items,
    summary: {
      cashPaisa: items.filter((a) => a.kind === "CASH").reduce((s, a) => s + a.balancePaisa, 0),
      bankPaisa: items.filter((a) => a.kind === "BANK").reduce((s, a) => s + a.balancePaisa, 0),
    },
  });
}

// POST /api/finance/accounts — open a cash/bank account
export async function POST(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const name = String(body.name ?? "").trim();
  const kind = body.kind === "BANK" ? "BANK" : "CASH";
  if (name.length < 2) return fail("Account name required");

  const account = await db.financialAccount.create({
    data: {
      orgId: user.orgId,
      name,
      kind,
      bankName: String(body.bankName ?? "").slice(0, 80),
      accountNumber: String(body.accountNumber ?? "").slice(0, 40),
      openingBalancePaisa: Math.max(0, Math.round(Number(body.openingBalancePaisa ?? 0))),
    },
  });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "account.create", entityType: "FinancialAccount", entityId: account.id,
    meta: { name, kind },
  });
  return json({ account }, 201);
}

// PATCH /api/finance/accounts?id=… — rename / deactivate
export async function PATCH(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.financialAccount.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  await snapshotVersion({ entityType: "FinancialAccount", entityId: id, data: existing, actorId: user.id });
  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const data: Record<string, unknown> = {};
  if (body.name !== undefined) data.name = String(body.name).slice(0, 80);
  if (body.active !== undefined) data.active = Boolean(body.active);
  if (body.bankName !== undefined) data.bankName = String(body.bankName).slice(0, 80);

  const account = await db.financialAccount.update({ where: { id }, data: data as never });
  await audit({ orgId: user.orgId, actorId: user.id, action: "account.update", entityType: "FinancialAccount", entityId: id });
  return json({ account });
}

// POST /api/finance/accounts/transfer — move money between accounts (balanced)
export async function PUT(req: NextRequest) {
  const guard = await requirePermission("accounting.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const fromId = String(body.fromAccountId ?? "");
  const toId = String(body.toAccountId ?? "");
  const amountPaisa = Math.round(Number(body.amountPaisa ?? 0));
  const date = String(body.date ?? new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date must be yyyy-mm-dd");
  if (fromId === toId) return fail("Source and destination must differ");
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("amount must be positive");

  const [from, to] = await Promise.all([
    db.financialAccount.findFirst({ where: { id: fromId, orgId: user.orgId, deletedAt: null } }),
    db.financialAccount.findFirst({ where: { id: toId, orgId: user.orgId, deletedAt: null } }),
  ]);
  if (!from || !to) return fail("Account not found", 404);

  const fromBalance = await accountBalance(user.orgId, from.id, from.openingBalancePaisa);
  if (fromBalance < amountPaisa) return fail("Insufficient balance in source account", 409);

  await db.$transaction(async (tx) => {
    await postJournal(tx, {
      orgId: user.orgId,
      date,
      memo: `Transfer ${from.name} → ${to.name}`,
      refType: "Transfer",
      enteredById: user.id,
      lines: [
        { accountCode: to.kind === "BANK" ? `BANK:${to.id}` : "CASH", accountId: to.id, debitPaisa: amountPaisa },
        { accountCode: from.kind === "BANK" ? `BANK:${from.id}` : "CASH", accountId: from.id, creditPaisa: amountPaisa },
      ],
    });
  });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "account.transfer", entityType: "FinancialAccount", entityId: from.id,
    meta: { from: from.name, to: to.name, amountPaisa },
  });
  return json({ ok: true }, 201);
}
