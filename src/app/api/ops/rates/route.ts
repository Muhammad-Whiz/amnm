import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

const FALLBACK = { RENT: 200_000, CHALLAN: 35_000 }; // PKR 2,000 / 350 defaults

// GET /api/ops/rates?siteId&date — effective rates + full history
export async function GET(req: NextRequest) {
  const guard = await requirePermission("sheets.view");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const siteId = req.nextUrl.searchParams.get("siteId");
  if (!siteId) return fail("siteId required");
  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  const history = await db.rateConfig.findMany({
    where: { siteId },
    orderBy: [{ effectiveFrom: "desc" }, { createdAt: "desc" }],
  });

  const dateStr = req.nextUrl.searchParams.get("date");
  const onDate = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();

  const effective = (type: string): number => {
    const hit = history.find(
      (r) => r.type === type && r.effectiveFrom.getTime() <= onDate.getTime()
    );
    if (hit) return hit.amountPaisa;
    const any = history.find((r) => r.type === type);
    return any ? any.amountPaisa : FALLBACK[type as keyof typeof FALLBACK];
  };

  return json({
    effective: { RENT: effective("RENT"), CHALLAN: effective("CHALLAN") },
    history: history.map((h) => ({
      id: h.id,
      type: h.type,
      amountPaisa: h.amountPaisa,
      effectiveFrom: h.effectiveFrom.toISOString().slice(0, 10),
      createdAt: h.createdAt,
    })),
  });
}

// POST /api/ops/rates (rates.manage) — new rate version with effective date
export async function POST(req: NextRequest) {
  const guard = await requirePermission("rates.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const body = await req.json().catch(() => null);
  if (!body) return fail("Invalid JSON");
  const siteId = String(body.siteId ?? "");
  const type = String(body.type ?? "");
  const amountPaisa = Math.round(Number(body.amountPaisa ?? 0));
  const effectiveFrom = String(body.effectiveFrom ?? "");

  if (!["RENT", "CHALLAN"].includes(type)) return fail("type must be RENT or CHALLAN");
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) return fail("amountPaisa must be positive");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveFrom)) return fail("effectiveFrom must be yyyy-mm-dd");

  const site = await db.site.findFirst({ where: { id: siteId, orgId: user.orgId } });
  if (!site) return fail("Site not found", 404);

  const rate = await db.rateConfig.create({
    data: { siteId, type, amountPaisa, effectiveFrom: new Date(`${effectiveFrom}T00:00:00`), createdBy: user.id },
  });

  await audit({
    orgId: user.orgId, actorId: user.id, siteId,
    action: "rate.create", entityType: "RateConfig", entityId: rate.id,
    meta: { type, amountPaisa, effectiveFrom },
  });
  return json({ rate }, 201);
}
