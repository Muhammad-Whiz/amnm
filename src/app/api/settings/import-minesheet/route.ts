import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// POST /api/settings/import-minesheet — one-time legacy import (brief Part 17)
// Accepts a MineSheet backup JSON (array of entries or { entries: [...] }).
// Entries are stored in the legacy SheetEntry table with migratedAt set;
// the old minesheet.vercel.app project stays untouched.
export async function POST(req: NextRequest) {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const raw = Array.isArray(body) ? body : Array.isArray(body.entries) ? body.entries : null;
  if (!raw) return fail("Expected an array of MineSheet entries or { entries: [...] }");
  if (raw.length === 0) return fail("No entries to import");
  if (raw.length > 2000) return fail("Import batch too large (max 2000 per call)");

  const orgId = user.orgId;
  const siteId = body.siteId ? String(body.siteId) : null;

  const rows = raw.slice(0, 2000).map((e: Record<string, unknown>) => ({
    type: String(e.type ?? (e.category ? "expense" : "mining")).slice(0, 20),
    title: String(e.title ?? e.machine ?? e.paidTo ?? "MineSheet record").slice(0, 160),
    data: JSON.stringify(e).slice(0, 8000),
    orgId,
    siteId,
    migratedAt: new Date(),
  }));

  const result = await db.sheetEntry.createMany({ data: rows });
  await audit({
    orgId, actorId: user.id,
    action: "legacy.import", entityType: "SheetEntry",
    meta: { imported: result.count, source: "minesheet" },
  });
  return json({ ok: true, imported: result.count }, 201);
}

// GET /api/settings/import-minesheet — count migrated records
export async function GET() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;
  const n = await db.sheetEntry.count({ where: { orgId: user.orgId } });
  return json({ migrated: n });
}
