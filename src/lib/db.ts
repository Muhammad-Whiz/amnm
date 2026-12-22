/**
 * AM&M — Database client (singleton).
 *
 * • Production (Vercel): Turso libSQL via @prisma/adapter-libsql driver adapter.
 * • Development: local SQLite file (DATABASE_URL=file:...).
 * • Set AMNM_FORCE_TURSO=1 locally to test the cloud path.
 *
 * Money: INTEGER paisa. Durations: INTEGER minutes. (see prisma/schema.prisma)
 */
import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function createPrisma(): PrismaClient {
  const useTurso =
    process.env.NODE_ENV === "production" ||
    process.env.AMNM_FORCE_TURSO === "1";

  if (useTurso) {
    const url = process.env.TURSO_DATABASE_URL;
    const authToken = process.env.TURSO_AUTH_TOKEN;
    if (!url || !authToken) {
      throw new Error(
        "AM&M: production requires TURSO_DATABASE_URL and TURSO_AUTH_TOKEN"
      );
    }
    // PrismaLibSQL v6.19 is a factory: pass libSQL Config directly.
    const adapter = new PrismaLibSQL({ url, authToken });
    return new PrismaClient({ adapter });
  }

  // Local dev — native SQLite file
  const url = process.env.DATABASE_URL ?? "file:./db/custom.db";
  return new PrismaClient({
    datasources: { db: { url } },
  });
}

export const db = globalForPrisma.prisma ?? createPrisma();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = db;
}

export type DB = typeof db;
