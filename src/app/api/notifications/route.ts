import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { json, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/notifications — inbox for the user (org broadcasts + personal)
export async function GET(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const unreadOnly = req.nextUrl.searchParams.get("unread") === "1";
  const items = await db.notification.findMany({
    where: {
      orgId: user.orgId,
      OR: [{ userId: null }, { userId: user.id }],
      ...(unreadOnly ? { readAt: null } : {}),
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const unread = await db.notification.count({
    where: { orgId: user.orgId, OR: [{ userId: null }, { userId: user.id }], readAt: null },
  });
  return json({ items, unread });
}

// POST /api/notifications — mark read {id?} or {all:1}
export async function POST(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => ({}));
  if (body.all) {
    await db.notification.updateMany({
      where: { orgId: user.orgId, OR: [{ userId: null }, { userId: user.id }], readAt: null },
      data: { readAt: new Date() },
    });
    return json({ ok: true });
  }
  if (body.id) {
    await db.notification.updateMany({
      where: { id: String(body.id), orgId: user.orgId, OR: [{ userId: null }, { userId: user.id }] },
      data: { readAt: new Date() },
    });
  }
  return json({ ok: true });
}
