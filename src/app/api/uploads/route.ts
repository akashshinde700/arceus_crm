import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { unlink } from "fs/promises";
import path from "path";

/** GET /api/uploads - media library (recent first) */
export async function GET(req: NextRequest) {
  const limit = Math.min(Number(req.nextUrl.searchParams.get("limit")) || 60, 200);
  const assets = await db.mediaAsset.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return NextResponse.json(assets);
}

/** DELETE /api/uploads?id=... - remove from library (and disk when local) */
export async function DELETE(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  try {
    const asset = await db.mediaAsset.findUnique({ where: { id } });
    if (!asset) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (asset.url.startsWith("/uploads/")) {
      await unlink(path.join(process.cwd(), "public", asset.url)).catch(() => undefined);
    }
    await db.mediaAsset.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Delete failed" }, { status: 500 });
  }
}
