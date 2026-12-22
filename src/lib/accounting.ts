// ─── Double-entry accounting engine (brief Part 7) ───────────────────────────
// Every posted transaction has balanced debit = credit lines.
import { Prisma, FinancialAccount } from "@prisma/client";
import { db } from "@/lib/db";

export interface JournalLineInput {
  accountCode: string;
  accountId?: string | null;
  debitPaisa?: number;
  creditPaisa?: number;
}

type Tx = Prisma.TransactionClient;

export async function defaultAccountFor(
  tx: Tx,
  orgId: string,
  method: string
): Promise<FinancialAccount> {
  const kind = /bank|transfer|cheque/i.test(method) ? "BANK" : "CASH";
  const acc = await tx.financialAccount.findFirst({
    where: { orgId, kind, active: true, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  if (acc) return acc;
  const any = await tx.financialAccount.findFirst({
    where: { orgId, active: true, deletedAt: null },
    orderBy: { createdAt: "asc" },
  });
  if (!any) {
    // Guarantee existence: create Main Cash once
    return tx.financialAccount.create({ data: { orgId, name: "Main Cash", kind: "CASH" } });
  }
  return any;
}

/**
 * Post a balanced journal entry + mirror LedgerLines for cash/bank movement.
 * Throws when unbalanced or when a BANK:* line lacks accountId.
 */
export async function postJournal(
  tx: Tx,
  opts: {
    orgId: string;
    date: string;
    memo: string;
    refType: string;
    refId?: string | null;
    enteredById?: string | null;
    clientUuid?: string | null;
    lines: JournalLineInput[];
  }
) {
  const lines = opts.lines
    .map((l) => ({
      accountCode: l.accountCode,
      accountId: l.accountId ?? null,
      debitPaisa: Math.max(0, Math.round(l.debitPaisa ?? 0)),
      creditPaisa: Math.max(0, Math.round(l.creditPaisa ?? 0)),
    }))
    .filter((l) => l.debitPaisa > 0 || l.creditPaisa > 0);

  if (lines.length < 2) throw new Error("A journal entry needs at least two lines");
  const debits = lines.reduce((s, l) => s + l.debitPaisa, 0);
  const credits = lines.reduce((s, l) => s + l.creditPaisa, 0);
  if (debits !== credits) {
    throw new Error(`Unbalanced entry: debit ${debits} ≠ credit ${credits}`);
  }
  for (const l of lines) {
    if (l.accountCode.startsWith("BANK:") && !l.accountId && !l.accountCode.includes("AR")) {
      throw new Error("BANK:* lines need an accountId");
    }
  }

  // Journal clientUuid is the idempotency key of the ORIGINAL post. After a
  // void (soft delete keeps the row), a repost with the same clientUuid would
  // hit the unique constraint — so a repost carries no clientUuid.
  let journalClientUuid = opts.clientUuid ?? null;
  if (journalClientUuid) {
    const existingEntry = await tx.journalEntry.findUnique({ where: { clientUuid: journalClientUuid }, select: { id: true } });
    if (existingEntry) journalClientUuid = null;
  }

  const entry = await tx.journalEntry.create({
    data: {
      orgId: opts.orgId,
      date: opts.date,
      memo: opts.memo.slice(0, 300),
      refType: opts.refType,
      refId: opts.refId ?? null,
      enteredById: opts.enteredById ?? null,
      clientUuid: journalClientUuid,
      lines: { create: lines },
    },
    include: { lines: true },
  });

  // Mirror cash/bank movement into LedgerLine for fast balances
  for (const l of lines) {
    const isCash = l.accountCode === "CASH";
    const isBank = l.accountCode.startsWith("BANK:");
    if (!isCash && !isBank) continue;
    let accountId = l.accountId;
    if (!accountId) {
      const acc =
        isCash
          ? await tx.financialAccount.findFirst({ where: { orgId: opts.orgId, kind: "CASH", active: true, deletedAt: null }, orderBy: { createdAt: "asc" } })
          : null;
      accountId = acc?.id ?? null;
      if (!accountId) continue;
    }
    await tx.ledgerLine.create({
      data: {
        orgId: opts.orgId,
        accountId,
        date: opts.date,
        debitPaisa: l.debitPaisa,
        creditPaisa: l.creditPaisa,
        description: opts.memo,
        refType: opts.refType,
        refId: opts.refId ?? null,
        enteredById: opts.enteredById ?? null,
      },
    });
  }

  return entry;
}

export async function postExpenseJournal(
  tx: Tx,
  e: { orgId: string; date: string; category: string; description: string; amountPaisa: number; method: string; id: string; enteredById?: string | null; clientUuid?: string | null; accountId?: string | null }
) {
  const acc = e.accountId
    ? await tx.financialAccount.findFirst({ where: { id: e.accountId, orgId: e.orgId } })
    : await defaultAccountFor(tx, e.orgId, e.method);
  if (!acc) throw new Error("No cash/bank account available");
  return postJournal(tx, {
    orgId: e.orgId,
    date: e.date,
    memo: `Expense — ${e.category}${e.description ? `: ${e.description}` : ""}`,
    refType: "Expense",
    refId: e.id,
    enteredById: e.enteredById ?? null,
    clientUuid: e.clientUuid ?? null,
    lines: [
      { accountCode: `EXPENSE:${e.category}`, debitPaisa: e.amountPaisa },
      { accountCode: acc.kind === "BANK" ? `BANK:${acc.id}` : "CASH", accountId: acc.id, creditPaisa: e.amountPaisa },
    ],
  });
}

export async function postIncomeJournal(
  tx: Tx,
  i: { orgId: string; date: string; description: string; amountPaisa: number; method: string; id: string; enteredById?: string | null; clientUuid?: string | null; accountId?: string | null }
) {
  const acc = i.accountId
    ? await tx.financialAccount.findFirst({ where: { id: i.accountId, orgId: i.orgId } })
    : await defaultAccountFor(tx, i.orgId, i.method);
  if (!acc) throw new Error("No cash/bank account available");
  return postJournal(tx, {
    orgId: i.orgId,
    date: i.date,
    memo: `Income${i.description ? ` — ${i.description}` : ""}`,
    refType: "Income",
    refId: i.id,
    enteredById: i.enteredById ?? null,
    clientUuid: i.clientUuid ?? null,
    lines: [
      { accountCode: acc.kind === "BANK" ? `BANK:${acc.id}` : "CASH", accountId: acc.id, debitPaisa: i.amountPaisa },
      { accountCode: "INCOME", creditPaisa: i.amountPaisa },
    ],
  });
}

/**
 * Daily sheet approval — accrue dumper rent + challan (brief Part 5+7).
 * Dr EXPENSE:Dumper Rent / Dr EXPENSE:Dumper Challan · Cr AP (contractors' payable).
 * Cash leaves the books when the payable is actually settled (invoice pay path).
 * Returns null when the sheet carries no cost (no dumper trips).
 */
export async function postSheetJournal(
  tx: Tx,
  s: {
    orgId: string; date: string; id: string;
    enteredById?: string | null; clientUuid?: string | null;
    rentPaisa: number; challanPaisa: number; label?: string;
  }
) {
  const lines: JournalLineInput[] = [];
  if (s.rentPaisa > 0) lines.push({ accountCode: "EXPENSE:Dumper Rent", debitPaisa: s.rentPaisa });
  if (s.challanPaisa > 0) lines.push({ accountCode: "EXPENSE:Dumper Challan", debitPaisa: s.challanPaisa });
  if (lines.length === 0) return null;
  lines.push({ accountCode: "AP", creditPaisa: s.rentPaisa + s.challanPaisa });
  return postJournal(tx, {
    orgId: s.orgId,
    date: s.date,
    memo: `Daily sheet — dumper rent & challan${s.label ? ` (${s.label})` : ""}`,
    refType: "DailySheet",
    refId: s.id,
    enteredById: s.enteredById ?? null,
    clientUuid: s.clientUuid ?? null,
    lines,
  });
}

export async function voidJournalForRef(tx: Tx, refType: string, refId: string) {
  await tx.journalEntry.updateMany({
    where: { refType, refId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  // Mirror cash/bank lines must be voided too, or balances double-count.
  await tx.ledgerLine.updateMany({
    where: { refType, refId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
}

export async function accountBalance(orgId: string, accountId: string, openingBalancePaisa: number) {
  const agg = await db.ledgerLine.aggregate({
    where: { orgId, accountId, deletedAt: null },
    _sum: { debitPaisa: true, creditPaisa: true },
  });
  return openingBalancePaisa + (agg._sum.debitPaisa ?? 0) - (agg._sum.creditPaisa ?? 0);
}

export function recomputeInvoiceStatus(amountPaisa: number, paidPaisa: number): string {
  if (paidPaisa <= 0) return "OPEN";
  if (paidPaisa >= amountPaisa) return "PAID";
  return "PARTIAL";
}
