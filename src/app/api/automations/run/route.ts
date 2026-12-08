import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { runAutomations, maybeDailyDigest } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";
import { tickEnrichment } from "@/lib/enrichment";

/**
 * Manual trigger for the automation engine (scheduler runs it every minute).
 * Runs: follow-up alerts/nudges, cooldowns, auto touches, campaign resume,
 * one enrichment pass, and the daily digest check.
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const result = await runAutomations();
    const resumed = await resumeCampaigns();
    const enrichment = await tickEnrichment().catch(() => null);
    await maybeDailyDigest().catch(() => false);
    return NextResponse.json({
      ...result,
      campaignsResumed: resumed,
      enrichment: enrichment ? { checked: enrichment.checked, enriched: enrichment.enriched, enrolled: enrichment.enrolled } : null,
    });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Automation run failed" }, { status: 500 });
  }
}

// GET is kept for old bookmarks / cron pings - same admin check as POST.
export async function GET(req: NextRequest) {
  return POST(req);
}
