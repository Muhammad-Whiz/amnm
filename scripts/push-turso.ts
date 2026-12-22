// ─── Push AM&M schema to Turso cloud database ────────────────────────────────
// Usage:  bun scripts/push-turso.ts <database-url> <auth-token>
// Or with env: TURSO_DATABASE_URL=… TURSO_AUTH_TOKEN=… bun scripts/push-turso.ts
// Idempotent: creates tables only if they do not already exist.

import { createClient } from "@libsql/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const url = process.argv[2] ?? process.env.TURSO_DATABASE_URL;
const token = process.argv[3] ?? process.env.TURSO_AUTH_TOKEN;

if (!url || !token) {
  console.error(
    "✗ Missing Turso credentials.\n" +
      "  Get the token: turso db tokens create <db-name>\n" +
      "  (or Turso dashboard → your database → Generate Token)\n" +
      "  Then: bun scripts/push-turso.ts libsql://… <token>"
  );
  process.exit(1);
}

const sql = readFileSync(join(import.meta.dir, "amnm-schema.sql"), "utf8");

const client = createClient({ url, authToken: token });

try {
  // Split into statements; execute each idempotently.
  const statements = sql
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  let created = 0;
  for (const stmt of statements) {
    try {
      await client.execute(stmt);
      created++;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!msg.includes("already exists")) throw e;
    }
  }
  console.log(`✓ AM&M schema pushed to Turso — ${created} statements executed.`);

  const check = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
  );
  const tables = check.rows.map((r) => String(r.name));
  console.log(`✓ Tables (${tables.length}): ${tables.join(", ")}`);
} catch (e) {
  const msg = e instanceof Error ? e.message : String(e);
  console.error("✗ Turso push failed:", msg.slice(0, 300));
  process.exit(1);
}
