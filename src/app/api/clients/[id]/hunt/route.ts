import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { startClientHunt } from "@/lib/client-scraper";

/**
 * POST /api/clients/[id]/hunt
 * Body: { location?: string, count?: number, minScore?: number }
 * Starts the hunt in the background and returns 202 + huntId.
 * UI polls GET /api/clients/[id] (hunts list) until the hunt is DONE.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = await req.json().catch(() => ({}));
    const result = await startClientHunt(id, {
      location: typeof body.location === "string" ? body.location : undefined,
      count: Number(body.count) || 10,
      minScore: Number(body.minScore) || 55,
      trigger: "MANUAL",
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error || "Could not start hunt" }, { status: 400 });
    }
    return NextResponse.json({ ok: true, huntId: result.huntId, status: "RUNNING" }, { status: 202 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Could not start hunt" }, { status: 500 });
  }
}
