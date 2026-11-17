import { NextResponse } from "next/server";
import { runAutomations } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";

/**
 * Manual trigger for the automation engine (scheduler runs it every minute).
 * Useful to verify from the UI: POST /api/automations/run
 */
export async function POST() {
  try {
    const result = await runAutomations();
    const resumed = await resumeCampaigns();
    return NextResponse.json({ ...result, campaignsResumed: resumed });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Automation run failed" }, { status: 500 });
  }
}

export async function GET() {
  return POST();
}
