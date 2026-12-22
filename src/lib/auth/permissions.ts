// ─── AM&M permission engine — enforced SERVER-side on every API route ────────
// (brief Part 3: permissions must be enforced on the server, not merely hidden)

export const PERMISSIONS = {
  "dashboard.view": "View executive dashboard",
  "sheets.view": "View daily working sheets",
  "sheets.write": "Create & edit daily working sheets",
  "sheets.approve": "Approve daily working sheets",
  "equipment.manage": "Manage machines, operators, drivers, trucks",
  "rates.manage": "Change rent/challan rates",
  "expenses.view": "View expenses",
  "expenses.write": "Create & edit expenses",
  "expenses.approve": "Approve expenses",
  "accounting.view": "View accounting (income, ledger, statements)",
  "accounting.manage": "Record income, invoices, payments, transfers",
  "suppliers.manage": "Manage suppliers",
  "customers.manage": "Manage customers",
  "reports.view": "View reports & analytics",
  "history.view": "View history & records",
  "journal.write": "Write site journal & notes",
  "reminders.manage": "Manage reminders",
  "users.manage": "Manage employee accounts & roles",
  "settings.manage": "Manage company settings",
  "audit.view": "Review audit logs",
  "export.data": "Export company records",
} as const;

export type PermKey = keyof typeof PERMISSIONS | string;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS);

/** System role presets (brief Part 3 examples enforced here). */
export const ROLE_PRESETS: Record<
  string,
  { label: string; description: string; permissions: string[] }
> = {
  SUPREME_OWNER: {
    label: "Supreme Owner",
    description: "Exclusive authority over the entire organization",
    permissions: ["*"],
  },
  SITE_MANAGER: {
    label: "Site Manager",
    description: "Runs a site: operations, expenses, reports",
    permissions: [
      "dashboard.view", "sheets.view", "sheets.write", "sheets.approve",
      "equipment.manage", "rates.manage", "expenses.view", "expenses.write",
      "expenses.approve", "accounting.view", "suppliers.manage",
      "customers.manage", "reports.view", "history.view", "journal.write",
      "reminders.manage", "export.data",
    ],
  },
  SUPERVISOR: {
    label: "Site Supervisor",
    description: "Enters daily operations; no accounting changes",
    permissions: [
      "dashboard.view", "sheets.view", "sheets.write", "expenses.view",
      "expenses.write", "reports.view", "history.view", "journal.write",
      "reminders.manage",
    ],
  },
  OPERATOR: {
    label: "Excavator Operator",
    description: "Submits machine working hours; no financial reports",
    permissions: ["sheets.view", "sheets.write", "journal.write"],
  },
  DRIVER: {
    label: "Dumper Driver",
    description: "Submits trip records",
    permissions: ["sheets.view", "sheets.write", "journal.write"],
  },
  ACCOUNTANT: {
    label: "Accountant",
    description: "Expenses, suppliers, payments; no equipment records",
    permissions: [
      "dashboard.view", "expenses.view", "expenses.write", "expenses.approve",
      "accounting.view", "accounting.manage", "suppliers.manage",
      "customers.manage", "reports.view", "history.view", "export.data",
    ],
  },
  ADMIN_STAFF: {
    label: "Administrative Staff",
    description: "Clerical support",
    permissions: ["dashboard.view", "sheets.view", "expenses.view", "expenses.write", "journal.write", "history.view"],
  },
};

/**
 * Effective permission check.
 * DENY overrides beat role grants; supreme owner implicitly holds everything;
 * role "*" = full grant. Enforced by requirePermission() on every API route.
 */
export function hasPermission(
  user: { isSupreme: boolean; rolePermissions: string[]; overrides: { permKey: string; effect: string }[] },
  perm: PermKey
): boolean {
  const deny = user.overrides.some((o) => o.permKey === perm && o.effect === "DENY");
  if (deny) return false;
  const allowOverride = user.overrides.some((o) => o.permKey === perm && o.effect === "ALLOW");
  if (allowOverride) return true;
  if (user.isSupreme) return true;
  return user.rolePermissions.includes("*") || user.rolePermissions.includes(perm);
}
