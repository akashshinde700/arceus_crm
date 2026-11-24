import { NextResponse } from "next/server";
import { runAutomations, maybeDailyDigest } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";
import { tickEnrichment } from "@/lib/enrichment";

/**
 * Manual trigger for the automation engine (scheduler runs it every minute).
 * Runs: follow-up alerts/nudges, cooldowns, auto touches, campaign resume,
 * one enrichment pass, and the daily digest check.
 */
export async function POST() {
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
    return NextResponse.json({ error: e instanceof Error ? e.message : "Automation run failed" }, { status: 500 });
  }
}

export async function GET() {
  return POST();
}
