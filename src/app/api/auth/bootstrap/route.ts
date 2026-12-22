import { NextRequest } from "next/server";
import { bootstrapStatus, performBootstrap } from "@/lib/auth/bootstrap";
import { audit, clientDevice, clientIp, fail, json } from "@/lib/api-auth";
import { createSession, setSessionCookie } from "@/lib/auth/session";
import { rateLimit, clearRateLimit } from "@/lib/auth/ratelimit";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

// GET /api/auth/bootstrap → setup availability status (no secrets revealed)
export async function GET() {
  try {
    const status = await bootstrapStatus();
    return json({
      available: status.available,
      secretConfigured: status.secretConfigured,
      reason: status.reason ?? null,
    });
  } catch {
    return json({ available: false, secretConfigured: false, reason: "Database unavailable" });
  }
}

// POST /api/auth/bootstrap → one-time supreme owner creation
export async function POST(req: NextRequest) {
  const ip = clientIp(req);
  const rl = rateLimit(`bootstrap:${ip}`, 5, 60_000, 10 * 60_000);
  if (!rl.ok) return fail("Too many attempts. Try later.", 429, { retryAfter: rl.retryAfterSec });

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return fail("Invalid JSON");
  }

  const setupSecret = String(body.setupSecret ?? "");
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  const email = body.email ? String(body.email).trim() : undefined;
  const phone = body.phone ? String(body.phone).trim() : undefined;

  if (!setupSecret || !username || !password) {
    return fail("setupSecret, username and password are required");
  }

  const result = await performBootstrap({ setupSecret, username, password, email, phone });
  if (!result.ok) return fail(result.error, 403);

  clearRateLimit(`bootstrap:${ip}`);

  const session = await createSession(result.userId, clientDevice(req), ip);
  await setSessionCookie(session.token, session.expiresAt);

  const org = await db.organization.findFirst();
  await audit({
    orgId: org?.id ?? "",
    actorId: result.userId,
    action: "auth.bootstrap",
    entityType: "User",
    entityId: result.userId,
    meta: { ip },
  });

  return json({ ok: true, userId: result.userId });
}
