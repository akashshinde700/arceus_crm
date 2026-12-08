import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { enrichmentStatus, tickEnrichment } from "@/lib/enrichment";

/**
 * Universal AI enrichment engine.
 * GET  -> status snapshot (pending counts, settings, running flag)
 * POST -> run one enrichment pass now ({ limit?: number } optional)
 */
export async function GET() {
  try {
    return NextResponse.json(await enrichmentStatus());
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "status failed" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const limit = Math.max(1, Math.min(20, Number(body?.limit) || 8));
    const result = await tickEnrichment({ limit });
    return NextResponse.json(result);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Enrichment run failed" }, { status: 500 });
  }
}
