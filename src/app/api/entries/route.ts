// ─── /api/entries — sheet history (Prisma + SQLite) ──────────────────────────

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET — list recent entries
export async function GET(req: NextRequest) {
  try {
    const limit = Math.min(
      parseInt(req.nextUrl.searchParams.get("limit") ?? "60", 10) || 60,
      200
    );
    const entries = await db.sheetEntry.findMany({
      orderBy: { createdAt: "desc" },
      take: limit,
      select: {
        id: true,
        type: true,
        title: true,
        data: true,
        createdAt: true,
      },
    });
    return NextResponse.json({ entries });
  } catch (e) {
    console.error("entries list failed", e);
    return NextResponse.json({ entries: [] }, { status: 200 });
  }
}

// POST — save an entry
export async function POST(req: NextRequest) {
  try {
    const { type, title, data } = await req.json();
    if (!type || !title || !data) {
      return NextResponse.json({ error: "Missing fields" }, { status: 400 });
    }
    const entry = await db.sheetEntry.create({
      data: { type, title, data: JSON.stringify(data) },
    });
    return NextResponse.json({ entry }, { status: 201 });
  } catch (e) {
    console.error("entry save failed", e);
    return NextResponse.json({ error: "Save failed" }, { status: 500 });
  }
}

// DELETE — remove an entry
export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) return NextResponse.json({ error: "Missing id" }, { status: 400 });
    await db.sheetEntry.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("entry delete failed", e);
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}
