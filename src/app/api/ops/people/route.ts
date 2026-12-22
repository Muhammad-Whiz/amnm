// ─── /api/ops/people — combined operators + drivers (dropdown pickers) ───────
// GET  ?siteId → both lists for one site (or all allowed sites)
// POST (equipment.manage) → {siteId, kind: "operator"|"driver", name, phone}

import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import {
  requireUser,
  requirePermission,
  audit,
  json,
  fail,
} from "@/lib/api-auth";
import { resolveScope } from "@/lib/ops/scope";
import { asString, readJson } from "@/lib/ops/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET — operators + drivers across the scope (one site or all allowed)
export async function GET(req: NextRequest) {
  try {
    const guard = await requireUser();
    if ("response" in guard) return guard.response;
    const { user } = guard;

    const siteId = req.nextUrl.searchParams.get("siteId") ?? "";
    const scope = await resolveScope(user, siteId || null);
    if (!scope) return fail("Site not found", 404);

    const inScope = { siteId: { in: scope.siteIds }, deletedAt: null };
    const [operators, drivers] = await Promise.all([
      db.operator.findMany({
        where: inScope,
        orderBy: { name: "asc" },
        select: { id: true, siteId: true, name: true, phone: true, active: true },
      }),
      db.driver.findMany({
        where: inScope,
        orderBy: { name: "asc" },
        select: { id: true, siteId: true, name: true, phone: true, active: true },
      }),
    ]);

    return json({ operators, drivers });
  } catch (e) {
    console.error("[ops] people failed", e);
    return fail(e instanceof Error ? e.message : "Server error", 500);
  }
}

// POST — create an operator or driver
export async function POST(req: NextRequest) {
  try {
    const guard = await requirePermission("equipment.manage");
    if ("response" in guard) return guard.response;
    const { user } = guard;

    const body = await readJson(req);
    if (!body) return fail("Invalid JSON body", 400);

    const siteId = asString(body.siteId, 64);
    if (!siteId) return fail("siteId is required", 400);
    const scope = await resolveScope(user, siteId);
    if (!scope) return fail("Site not found", 404);

    const kind = asString(body.kind, 20).toLowerCase();
    if (kind !== "operator" && kind !== "driver")
      return fail('kind must be "operator" or "driver"', 400);

    const name = asString(body.name, 120);
    if (!name) return fail("name is required", 400);
    const phone = asString(body.phone, 40);

    const person =
      kind === "operator"
        ? await db.operator.create({ data: { siteId, name, phone } })
        : await db.driver.create({ data: { siteId, name, phone } });

    await audit({
      orgId: user.orgId,
      actorId: user.id,
      siteId,
      action: "people.create",
      entityType: kind === "operator" ? "Operator" : "Driver",
      entityId: person.id,
      meta: { name },
    });

    return json({ person }, 201);
  } catch (e) {
    console.error("[ops] people failed", e);
    return fail(e instanceof Error ? e.message : "Server error", 500);
  }
}
