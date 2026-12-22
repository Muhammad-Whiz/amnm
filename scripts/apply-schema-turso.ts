/**
 * AM&M — apply Prisma DDL to Turso (libSQL) cloud database.
 * Idempotent: uses IF NOT EXISTS wrappers via sqlite_master check.
 * Run: bun scripts/apply-schema-turso.ts
 */
import { createClient } from "@libsql/client";
import { readFileSync } from "fs";

const url = process.env.TURSO_DATABASE_URL!;
const token = process.env.TURSO_AUTH_TOKEN!;

if (!url || !token) {
  console.error("Missing TURSO_DATABASE_URL or TURSO_AUTH_TOKEN");
  process.exit(1);
}

const db = createClient({ url, authToken: token });

const raw = readFileSync("/tmp/amm_schema.sql", "utf-8");

// Split on statement terminators, keep CREATE TABLE/INDEX/UNIQUE/TRIGGER units
const statements: string[] = [];
let buf = "";
for (const line of raw.split("\n")) {
  buf += line + "\n";
  if (/;\s*$/.test(line)) {
    const stmt = buf.trim();
    if (stmt.length > 1) statements.push(stmt);
    buf = "";
  }
}

console.log(`Parsed ${statements.length} statements.`);

// sqlite from Prisma DDL has no IF NOT EXISTS — check existing objects first
const existing = await db.execute(
  "SELECT name FROM sqlite_master WHERE type IN ('table','index','trigger')"
);
const have = new Set(existing.rows.map((r) => String(r.name)));

let created = 0;
let skipped = 0;
const errors: string[] = [];

for (const stmt of statements) {
  // extract object name: CREATE TABLE "X" / CREATE UNIQUE INDEX "Y" ...
  const m = stmt.match(/CREATE (?:UNIQUE )?(?:INDEX|TABLE) (?:IF NOT EXISTS )?"([^"]+)"/i);
  const name = m?.[1];
  if (name && have.has(name)) {
    skipped++;
    continue;
  }
  try {
    await db.execute(stmt);
    created++;
    if (name) console.log(`  ✓ ${name}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    errors.push(`${name ?? "unknown"}: ${msg}`);
    console.error(`  ✗ ${name ?? "unknown"}: ${msg}`);
  }
}

// Verify
const check = await db.execute(
  "SELECT type, COUNT(*) as n FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%' GROUP BY type"
);
console.log("\n── Turso verification ──");
for (const r of check.rows) {
  console.log(`  ${r.type}: ${r.n}`);
}

const tables = await db.execute(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_%' ESCAPE '\\' ORDER BY name"
);
console.log(`\nTables (${tables.rows.length}):`);
for (const t of tables.rows) console.log(`  • ${t.name}`);

if (errors.length) {
  console.error(`\n${errors.length} errors — see above.`);
  process.exit(1);
}
console.log(`\nDONE. created=${created} skipped=${skipped}`);
