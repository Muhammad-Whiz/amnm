import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// Receipt attachments (brief Part 6 — vouchers; Part 15 — export evidence)
// Small receipts are stored inline (libSQL BLOB) — cap 5 MB.
const MAX_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/heic",
  "application/pdf",
]);

async function expenseInOrg(id: string, orgId: string) {
  return db.expense.findFirst({ where: { id, orgId, deletedAt: null } });
}

// GET /api/finance/expenses/[id]/attachment — metadata list
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("expenses.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await ctx.params;

  const expense = await expenseInOrg(id, user.orgId);
  if (!expense) return fail("Expense not found", 404);

  const rows = await db.attachment.findMany({
    where: { entityType: "Expense", entityId: id },
    select: { id: true, filename: true, mime: true, sizeBytes: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });
  return json({ items: rows });
}

// POST /api/finance/expenses/[id]/attachment — multipart upload (field: "file")
export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("expenses.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await ctx.params;

  const expense = await expenseInOrg(id, user.orgId);
  if (!expense) return fail("Expense not found", 404);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("multipart/form-data body required");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return fail("file field missing");
  if (file.size === 0) return fail("file is empty");
  if (file.size > MAX_BYTES) return fail("File too large — 5 MB maximum", 413);
  const mime = file.type || "application/octet-stream";
  if (!ALLOWED_MIME.has(mime)) {
    return fail("Unsupported file type — PNG, JPEG, WebP, HEIC or PDF only", 415);
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const att = await db.attachment.create({
    data: {
      orgId: user.orgId,
      entityType: "Expense",
      entityId: id,
      filename: file.name.slice(0, 200) || "receipt",
      mime,
      sizeBytes: file.size,
      data: Buffer.from(bytes),
    },
    select: { id: true, filename: true, mime: true, sizeBytes: true, createdAt: true },
  });

  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "attachment.create", entityType: "Expense", entityId: id,
    meta: { attachmentId: att.id, filename: att.filename, sizeBytes: att.sizeBytes },
  });
  return json({ attachment: att }, 201);
}

// DELETE /api/finance/expenses/[id]/attachment?attachmentId=…
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("expenses.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await ctx.params;

  const expense = await expenseInOrg(id, user.orgId);
  if (!expense) return fail("Expense not found", 404);

  const attachmentId = req.nextUrl.searchParams.get("attachmentId");
  if (!attachmentId) return fail("attachmentId required");

  const att = await db.attachment.findFirst({
    where: { id: attachmentId, entityType: "Expense", entityId: id, orgId: user.orgId },
  });
  if (!att) return fail("Attachment not found", 404);

  await db.attachment.delete({ where: { id: attachmentId } });
  await audit({
    orgId: user.orgId, actorId: user.id,
    action: "attachment.delete", entityType: "Expense", entityId: id,
    meta: { attachmentId, filename: att.filename },
  });
  return json({ ok: true });
}
