import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { audit, fail, json, requirePermission, requireUser } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// GET /api/settings — company settings bundle (readable by any signed-in user)
export async function GET() {
  const guard = await requireUser();
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const settings = await db.setting.findMany({ where: { orgId: user.orgId } });
  const map: Record<string, unknown> = {};
  for (const s of settings) {
    try {
      map[s.key] = JSON.parse(s.value);
    } catch {
      map[s.key] = s.value;
    }
  }
  return json({ settings: map });
}

// PUT /api/settings?key=… — update one settings key (settings.manage)
export async function PUT(req: NextRequest) {
  const guard = await requirePermission("settings.manage");
  if ("response" in guard) return guard.response;
  const { user } = guard;

  const key = req.nextUrl.searchParams.get("key");
  if (!key) return fail("key required");
  const ALLOWED = ["signatories", "expenseCategories", "paymentMethods", "companyProfile", "notificationPrefs"];
  if (!ALLOWED.includes(key)) return fail("Key not editable", 403);

  const body = await req.json().catch(() => null);
  if (body === null || body === undefined) return fail("Invalid JSON body");

  const value = JSON.stringify(body);
  const existing = await db.setting.findUnique({ where: { orgId_key: { orgId: user.orgId, key } } });
  const setting = existing
    ? await db.setting.update({ where: { id: existing.id }, data: { value } })
    : await db.setting.create({ data: { orgId: user.orgId, key, value } });

  await audit({ orgId: user.orgId, actorId: user.id, action: "settings.update", entityType: "Setting", entityId: setting.id, meta: { key } });
  return json({ ok: true });
}
