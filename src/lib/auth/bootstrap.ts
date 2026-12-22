// ─── One-time owner bootstrap + org seeding (brief Parts 3, 4) ───────────────
// Secure procedure:
//   1. Requires SETUP_SECRET env var (server-side only, never in the client).
//   2. Only works while the organization has zero users.
//   3. Creates: org "ABdullah Mine & Minerals", supreme owner Abdullah Mughal,
//      system roles, Lattrite Jabri Site, default rate configs, signatories.
//   4. Bootstrap self-disables (setting `bootstrapCompleted`).
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { ROLE_PRESETS } from "@/lib/auth/permissions";

export const BOOTSTRAP_ORG_NAME = "ABdullah Mine & Minerals";
export const BOOTSTRAP_OWNER_NAME = "Abdullah Mughal";
export const DEFAULT_SITE_NAME = "Lattrite Jabri Site";

export async function bootstrapStatus(): Promise<{
  available: boolean;
  secretConfigured: boolean;
  reason?: string;
}> {
  const secretConfigured = Boolean(process.env.SETUP_SECRET);
  const userCount = await db.user.count();
  if (userCount > 0) {
    return { available: false, secretConfigured, reason: "Owner already created" };
  }
  if (!secretConfigured) {
    return {
      available: false,
      secretConfigured,
      reason: "SETUP_SECRET environment variable is not configured",
    };
  }
  return { available: true, secretConfigured };
}

export interface BootstrapInput {
  setupSecret: string;
  username: string;
  password: string;
  email?: string;
  phone?: string;
}

export async function performBootstrap(
  input: BootstrapInput
): Promise<{ ok: true; userId: string } | { ok: false; error: string }> {
  const status = await bootstrapStatus();
  if (!status.available) return { ok: false, error: status.reason ?? "Unavailable" };

  const secret = process.env.SETUP_SECRET ?? "";
  const a = Buffer.from(input.setupSecret);
  const b = Buffer.from(secret);
  if (a.length !== b.length || !timingSafeEq(a, b)) {
    return { ok: false, error: "Invalid setup secret" };
  }

  // Never allow re-claim race
  const existing = await db.user.count();
  if (existing > 0) return { ok: false, error: "Owner already created" };

  const pwdIssues = passwordIssuesLocal(input.password);
  if (pwdIssues.length) return { ok: false, error: `Weak password: ${pwdIssues.join(", ")}` };
  if (!/^[a-z0-9_.-]{3,30}$/i.test(input.username)) {
    return { ok: false, error: "Username must be 3-30 letters/digits/._-" };
  }

  const passwordHash = await hashPassword(input.password);

  // Seed the whole organization in one transaction
  const result = await db.$transaction(async (tx) => {
    const org = await tx.organization.create({
      data: { name: BOOTSTRAP_ORG_NAME, shortName: "AM&M", currency: "PKR" },
    });

    // System roles from presets
    const roleMap = new Map<string, string>();
    for (const [key, preset] of Object.entries(ROLE_PRESETS)) {
      const role = await tx.role.create({
        data: {
          orgId: org.id,
          name: key,
          description: preset.description,
          permissions: JSON.stringify(preset.permissions),
          isSystem: true,
        },
      });
      roleMap.set(key, role.id);
    }

    const owner = await tx.user.create({
      data: {
        orgId: org.id,
        username: input.username.toLowerCase(),
        email: input.email ?? null,
        phone: input.phone ?? null,
        fullName: BOOTSTRAP_OWNER_NAME,
        passwordHash,
        position: "Owner / CEO",
        isSupreme: true,
        roleId: roleMap.get("SUPREME_OWNER")!,
      },
    });

    const site = await tx.site.create({
      data: {
        orgId: org.id,
        name: DEFAULT_SITE_NAME,
        location: "Lattrite",
        isDefault: true,
      },
    });

    await tx.siteAssignment.create({
      data: { userId: owner.id, siteId: site.id },
    });

    // Default configurable rates (brief Part 5) — PKR 2000 rent, 350 challan
    const today = new Date().toISOString().slice(0, 10);
    await tx.rateConfig.createMany({
      data: [
        { siteId: site.id, type: "RENT", amountPaisa: 200_000, effectiveFrom: new Date(today), createdBy: owner.id },
        { siteId: site.id, type: "CHALLAN", amountPaisa: 35_000, effectiveFrom: new Date(today), createdBy: owner.id },
      ],
    });

    // Company settings (brief Parts 5/6/16)
    await tx.setting.createMany({
      data: [
        {
          orgId: org.id,
          key: "signatories",
          value: JSON.stringify({
            fariqAwal: "Fariq Awal",
            fariqDom: "Fariq Dom",
            supervisor: "Supervisor (Jabri)",
            operator: "Operator Sign",
          }),
        },
        {
          orgId: org.id,
          key: "expenseCategories",
          value: JSON.stringify([
            "Diesel Purchases", "Equipment Maintenance", "Machinery Repairs",
            "Employee Salaries", "Labour Payments", "Transportation",
            "Food and Accommodation", "Vehicle Expenses", "Site Administration",
            "Supplier Payments", "Government Charges", "Other Expenses",
          ]),
        },
        {
          orgId: org.id,
          key: "paymentMethods",
          value: JSON.stringify(["Cash", "Bank Transfer", "Cheque", "Other"]),
        },
        {
          orgId: org.id,
          key: "bootstrapCompleted",
          value: JSON.stringify({ at: new Date().toISOString() }),
        },
      ],
    });

    // Default cash account
    await tx.financialAccount.create({
      data: { orgId: org.id, name: "Main Cash", kind: "CASH" },
    });

    await tx.auditLog.create({
      data: {
        orgId: org.id,
        actorId: owner.id,
        action: "system.bootstrap",
        entityType: "Organization",
        entityId: org.id,
        meta: JSON.stringify({ site: site.name }),
      },
    });

    return { userId: owner.id };
  });

  return { ok: true, userId: result.userId };
}

function timingSafeEq(a: Buffer, b: Buffer): boolean {
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function passwordIssuesLocal(pw: string): string[] {
  const issues: string[] = [];
  if (pw.length < 10) issues.push("min 10 chars");
  if (!/[A-Za-z]/.test(pw)) issues.push("letter required");
  if (!/[0-9]/.test(pw)) issues.push("number required");
  if (!/[^A-Za-z0-9]/.test(pw)) issues.push("symbol required");
  return issues;
}
