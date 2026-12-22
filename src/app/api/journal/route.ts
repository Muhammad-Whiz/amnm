import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// ─── Site Journal (diary) + Notes toolkit ─────────────────────────────────────
// GET /api/journal?siteId&from&to  → diary entries
// POST { siteId, date, text, clientUuid? }
// DELETE ?id=

export async function GET(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const sp = req.nextUrl.searchParams;
  const siteId = sp.get("siteId");
  const kind = sp.get("kind") ?? "diary";

  if (kind === "notes") {
    const notes = await db.note.findMany({
      where: { orgId: user.orgId, deletedAt: null, ...(siteId ? { siteId } : {}) },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return json({ items: notes });
  }

  const from = sp.get("from");
  const to = sp.get("to");
  const siteIds = user.isSupreme
    ? (await db.site.findMany({ where: { orgId: user.orgId }, select: { id: true } })).map((s) => s.id)
    : user.siteIds;

  const diary = await db.journalDiary.findMany({
    where: {
      orgId: user.orgId,
      deletedAt: null,
      siteId: siteId ? siteId : { in: siteIds },
      ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: { user: { select: { fullName: true } }, site: { select: { name: true } } },
  });

  const days = new Set(diary.map((d) => d.date));
  return json({ items: diary, streak: { entries: diary.length, days: days.size } });
}

export async function POST(req: NextRequest) {
  const guard = await requirePermission("journal.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const kind = String(body.kind ?? "diary");
  const text = String(body.text ?? "").trim();
  if (!text) return fail("Text required");
  if (text.length > 5000) return fail("Text too long (5000 max)");

  if (kind === "note") {
    const note = await db.note.create({
      data: {
        orgId: user.orgId,
        siteId: body.siteId ? String(body.siteId) : null,
        userId: user.id,
        text,
      },
    });
    return json({ item: note }, 201);
  }

  const siteId = String(body.siteId ?? "");
  const date = String(body.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail("date must be yyyy-mm-dd");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  const clientUuid = body.clientUuid ? String(body.clientUuid) : null;
  if (clientUuid) {
    const existing = await db.journalDiary.findUnique({ where: { clientUuid } });
    if (existing) return json({ item: existing, idempotent: true });
  }

  const entry = await db.journalDiary.create({
    data: { orgId: user.orgId, siteId, userId: user.id, date, text, clientUuid },
  });
  await audit({ orgId: user.orgId, actorId: user.id, siteId, action: "journal.create", entityType: "JournalDiary", entityId: entry.id });
  return json({ item: entry }, 201);
}

export async function DELETE(req: NextRequest) {
  const guard = await requirePermission("journal.write");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  const kind = req.nextUrl.searchParams.get("kind") ?? "diary";
  if (!id) return fail("id required");

  if (kind === "note") {
    const note = await db.note.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
    if (!note) return fail("Not found", 404);
    if (note.userId !== user.id && !user.isSupreme) return fail("Own notes only", 403);
    await db.note.update({ where: { id }, data: { deletedAt: new Date() } });
    return json({ ok: true });
  }

  const entry = await db.journalDiary.findFirst({ where: { id, orgId: user.orgId, deletedAt: null } });
  if (!entry) return fail("Not found", 404);
  if (entry.userId !== user.id && !user.isSupreme) return fail("Own entries only", 403);
  await db.journalDiary.update({ where: { id }, data: { deletedAt: new Date() } });
  await audit({ orgId: user.orgId, actorId: user.id, action: "journal.delete", entityType: "JournalDiary", entityId: id });
  return json({ ok: true });
}
