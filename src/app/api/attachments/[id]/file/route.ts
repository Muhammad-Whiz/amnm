import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/attachments/[id]/file — authenticated raw download.
// Org-scoped: a signed-in user can only fetch attachments of their organization.
export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const guard = await requirePermission("expenses.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const { id } = await ctx.params;

  const att = await db.attachment.findFirst({ where: { id, orgId: user.orgId } });
  if (!att || !att.data) return fail("Attachment not found", 404);

  const filename = att.filename.replace(/[^\w.\- ()]/g, "_");
  return new Response(new Uint8Array(att.data), {
    status: 200,
    headers: {
      "Content-Type": att.mime || "application/octet-stream",
      "Content-Length": String(att.sizeBytes || att.data.length),
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
