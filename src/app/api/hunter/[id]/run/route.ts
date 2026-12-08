import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { startHunterRun } from "@/lib/ai-hunter";

/**
 * POST -> run this hunter NOW (manual trigger). The API responds instantly
 * with the run id; the hunt continues in the background (web search +
 * AI extraction typically takes 30s-3min). Poll GET /api/hunter for status.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const { id } = await params;
    const result = await startHunterRun(id, "MANUAL");
    if (!result.runId) {
      return NextResponse.json({ error: result.error || "Could not start the run" }, { status: 409 });
    }
    return NextResponse.json({ runId: result.runId, note: "Hunt started - leads will appear in a minute or two." });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to start run" }, { status: 500 });
  }
}
