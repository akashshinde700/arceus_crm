import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { enrichClientProspects } from "@/lib/client-scraper";

/**
 * POST /api/clients/[id]/enrich
 * Body: { limit?: number }
 * Fills in real email / phone / website / address for the client's prospects
 * that are missing contact details. Searches the web per prospect and only
 * accepts details backed by evidence (never invented).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = await req.json().catch(() => ({}));
    const limit = Number(body?.limit) || 10;
    // Runs a web search + AI extraction per prospect (about 5-10s each).
    // Kept synchronous so the UI gets the final counts back in one call.
    const result = await enrichClientProspects(id, { limit });
    return NextResponse.json(result, { status: 200 });
  } catch (e) {
    return NextResponse.json(
      { checked: 0, enriched: 0, skipped: 0, note: e instanceof Error ? e.message.slice(0, 200) : "Enrich failed" },
      { status: 500 }
    );
  }
}
