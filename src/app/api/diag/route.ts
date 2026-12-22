import { json } from "@/lib/api-auth";

export const dynamic = "force-dynamic";

// TEMPORARY diagnostic — booleans only, no secrets. Remove after use.
export async function GET() {
  return json({
    hasSetupSecret: Boolean(process.env.SETUP_SECRET),
    hasTursoUrl: Boolean(process.env.TURSO_DATABASE_URL),
    hasTursoToken: Boolean(process.env.TURSO_AUTH_TOKEN),
    hasDatabaseUrl: Boolean(process.env.DATABASE_URL),
    isVercel: Boolean(process.env.VERCEL),
    nodeEnv: process.env.NODE_ENV,
  });
}
