/**
 * AM&M — Turso schema drift repair (brief Part 12/18 tooling).
 * Compares Prisma's expected DDL against the live Turso database and
 * adds any missing tables / indexes / columns. Never drops data.
 * Run: bun scripts/sync-schema-turso.ts
 */
import { createClient } from "@libsql/client";
import { execSync } from "child_process";
import { readFileSync } from "fs";

const url = process.env.TURSO_DATABASE_URL!;
const token = process.env.TURSO_AUTH_TOKEN!;
if (!url || !token) {
  console.error("Missing TURSO_DATABASE_URL / TURSO_AUTH_TOKEN");
  process.exit(1);
}
const db = createClient({ url, authToken: token });

// 1. Expected DDL from the Prisma schema
const ddl = execSync(
  "bunx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script",
  { encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 }
);

// 2. Parse expected tables → columns, indexes
interface ExpectedCol { name: string; decl: string }
const expectedTables = new Map<string, ExpectedCol[]>();
const expectedIndexes: string[] = [];
let cur: string | null = null;
for (const raw of ddl.split("\n")) {
  const line = raw.trim();
  const tm = line.match(/^CREATE TABLE "([^"]+)"/);
  if (tm) { cur = tm[1]; expectedTables.set(cur, []); continue; }
  const im = line.match(/^CREATE (?:UNIQUE )?INDEX "([^"]+)" ON "([^"]+)"/);
  if (im) { expectedIndexes.push(line.replace(/;$/, "")); cur = null; continue; }
  if (cur) {
    const cm = line.match(/^"([^"]+)"\s+(.+?),?$/);
    if (cm && !/^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY|CONSTRAINT)/i.test(cm[1])) {
      expectedTables.get(cur)!.push({ name: cm[1], decl: cm[2].replace(/,$/, "") });
    }
    if (/^\);?$/.test(line)) cur = null;
  }
}

let fixes = 0;

// 3. Create missing tables
for (const [table, cols] of expectedTables) {
  const exists = await db.execute({
    sql: "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    args: [table],
  });
  if (exists.rows.length === 0) {
    const colSql = cols.map((c) => `"${c.name}" ${c.decl}`).join(",\n    ");
    await db.execute(`CREATE TABLE "${table}" (\n    ${colSql}\n)`);
    console.log(`✓ created table ${table}`);
    fixes++;
  }
}

// 4. Add missing columns (ALTER ADD — data-preserving)
for (const [table, cols] of expectedTables) {
  const info = await db.execute({ sql: `PRAGMA table_info('${table}')`, args: [] });
  const have = new Set(info.rows.map((r) => String(r.name)));
  for (const c of cols) {
    if (!have.has(c.name)) {
      await db.execute(`ALTER TABLE "${table}" ADD COLUMN "${c.name}" ${c.decl}`);
      console.log(`✓ added column ${table}.${c.name}`);
      fixes++;
    }
  }
}

// 5. Create missing indexes
const haveIdx = await db.execute("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'");
const idxSet = new Set(haveIdx.rows.map((r) => String(r.name)));
for (const stmt of expectedIndexes) {
  const m = stmt.match(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/);
  if (m && !idxSet.has(m[1])) {
    try {
      await db.execute(stmt);
      console.log(`✓ created index ${m[1]}`);
      fixes++;
    } catch (e) {
      console.error(`✗ index ${m[1]}:`, e instanceof Error ? e.message : e);
    }
  }
}

console.log(`\nDrift repair complete — ${fixes} fix(es).`);
if (readFileSync("prisma/schema.prisma", "utf-8").length === 0) process.exit(1);
