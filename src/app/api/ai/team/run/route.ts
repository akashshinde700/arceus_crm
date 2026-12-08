import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { runAiAgentTasks } from "@/lib/ai-agents";

/**
 * Make the AI Team actually WORK: one task pass for every enabled agent
 * (Riya first-calls, Arjun re-engagement, Meera insights, Dev inbox sweep).
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const result = await runAiAgentTasks("MANUAL");
    const total = result.results.reduce((sum, r) => sum + r.tasks, 0);
    return NextResponse.json({
      ok: true,
      totalTasks: total,
      ranAt: result.ranAt,
      results: result.results,
    });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Agent run failed" }, { status: 500 });
  }
}
