import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { fail, json, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// ─── Reminders (device alarms; syncs enabled flag to cloud) ───────────────────
// GET → list for user. POST → upsert {clientUuid, title, time, repeat, tone, enabled, kind, dueDate?}
// PATCH ?id= → toggle/update. DELETE ?id= → soft delete.

export async function GET() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const items = await db.reminder.findMany({
    where: { userId: user.id, deletedAt: null },
    orderBy: [{ enabled: "desc" }, { time: "asc" }],
  });
  return json({ items });
}

export async function POST(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const title = String(body.title ?? "").trim().slice(0, 120);
  const time = String(body.time ?? "");
  if (!title) return fail("Title required");
  if (!/^\d{2}:\d{2}$/.test(time)) return fail("time must be HH:MM");

  const data = {
    orgId: user.orgId,
    siteId: body.siteId ? String(body.siteId) : null,
    userId: user.id,
    title,
    time,
    repeat: ["once", "daily", "weekdays"].includes(String(body.repeat)) ? String(body.repeat) : "once",
    tone: String(body.tone ?? "chime").slice(0, 20),
    kind: ["SHIFT", "MAINTENANCE", "PAYMENT", "DEADLINE", "CUSTOM"].includes(String(body.kind)) ? String(body.kind) : "CUSTOM",
    dueDate: body.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(body.dueDate)) ? String(body.dueDate) : null,
    enabled: body.enabled !== false,
  };

  if (body.clientUuid) {
    const existing = await db.reminder.findUnique({ where: { id: String(body.clientUuid) } }).catch(() => null);
    if (existing && existing.userId === user.id) {
      const updated = await db.reminder.update({ where: { id: existing.id }, data });
      return json({ item: updated, idempotent: true });
    }
  }

  const item = await db.reminder.create({ data: { ...data, id: body.clientUuid && /^[a-z0-9-]{8,40}$/i.test(String(body.clientUuid)) ? String(body.clientUuid) : undefined } });
  return json({ item }, 201);
}

export async function PATCH(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.reminder.findFirst({ where: { id, userId: user.id, deletedAt: null } });
  if (!existing) return fail("Not found", 404);

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");

  const data: Record<string, unknown> = {};
  if (body.title !== undefined) data.title = String(body.title).slice(0, 120);
  if (body.time !== undefined && /^\d{2}:\d{2}$/.test(String(body.time))) data.time = String(body.time);
  if (body.enabled !== undefined) data.enabled = Boolean(body.enabled);
  if (body.tone !== undefined) data.tone = String(body.tone).slice(0, 20);
  if (body.repeat !== undefined && ["once", "daily", "weekdays"].includes(String(body.repeat))) data.repeat = String(body.repeat);

  const item = await db.reminder.update({ where: { id }, data: data as never });
  return json({ item });
}

export async function DELETE(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const id = req.nextUrl.searchParams.get("id");
  if (!id) return fail("id required");
  const existing = await db.reminder.findFirst({ where: { id, userId: user.id } });
  if (!existing) return fail("Not found", 404);
  await db.reminder.update({ where: { id }, data: { deletedAt: new Date() } });
  return json({ ok: true });
}
