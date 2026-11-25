import { runAutomations, maybeDailyDigest } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";
import { tickHunters } from "@/lib/ai-hunter";
import { tickClientAutomation } from "@/lib/client-automation";
import { tickEnrichment } from "@/lib/enrichment";
import { markSchedulerTick, reapStaleRuns } from "@/lib/autopilot-health";
import { bootstrapAutopilot, runNightlyMaintenance } from "@/lib/maintenance";

/**
 * Background scheduler for the CRM automation engine.
 * - Resumes any RUNNING campaign queues (survives restarts)
 * - Runs follow-up / cool-down / auto-touch automations every 60s
 * - Starts due AI Hunter runs (autonomous lead hunting) every 60s
 * - Starts due Client Autopilot hunts + auto outreach every 60s
 * - Enriches leads missing email/phone with AI web research every 60s (capped)
 * - Fires the morning autopilot digest (9 AM IST, once per day)
 * - Nightly maintenance (1 AM IST): trims notifications, archives stale
 *   conversations, tags dead-end leads
 * - Self-starts: bootstraps settings + a starter hunter when none exist
 * Started once from src/instrumentation.ts (Node runtime only).
 */

const globalScheduler = globalThis as unknown as {
  __crmSchedulerStarted?: boolean;
};

export function startScheduler(): void {
  if (globalScheduler.__crmSchedulerStarted) return;
  globalScheduler.__crmSchedulerStarted = true;

  // self-start: guarantee settings + a starter hunter exist so the autopilot
  // is never idle on a fresh boot (runs once, guarded inside)
  void bootstrapAutopilot();

  const tick = async () => {
    markSchedulerTick();
    try {
      const reap = await reapStaleRuns();
      if (reap.total > 0) console.log(`[scheduler] health check reaped ${reap.total} stuck job(s)`);
    } catch (e) {
      console.error("[scheduler] reapStaleRuns failed:", e);
    }
    try {
      const resumed = await resumeCampaigns();
      if (resumed > 0) console.log(`[scheduler] resumed ${resumed} campaign queue(s)`);
    } catch (e) {
      console.error("[scheduler] resumeCampaigns failed:", e);
    }
    try {
      const r = await runAutomations();
      if (r.ownerAlerts || r.customerNudges.length || r.cooldownReady || r.touches.length) {
        console.log(
          `[scheduler] automations: ownerAlerts=${r.ownerAlerts} nudges=${r.customerNudges.length} cooldown=${r.cooldownReady} touches=${r.touches.length}`
        );
      }
    } catch (e) {
      console.error("[scheduler] runAutomations failed:", e);
    }
    try {
      await tickHunters();
    } catch (e) {
      console.error("[scheduler] tickHunters failed:", e);
    }
    try {
      await tickClientAutomation();
    } catch (e) {
      console.error("[scheduler] tickClientAutomation failed:", e);
    }
    try {
      const e = await tickEnrichment();
      if (e.enriched > 0) console.log(`[scheduler] enrichment: ${e.note}`);
    } catch (e) {
      console.error("[scheduler] tickEnrichment failed:", e);
    }
    try {
      const digestFired = await maybeDailyDigest();
      if (digestFired) console.log("[scheduler] morning autopilot digest fired");
    } catch (e) {
      console.error("[scheduler] maybeDailyDigest failed:", e);
    }
    try {
      const m = await runNightlyMaintenance();
      if (m.ran) console.log(`[scheduler] nightly maintenance: ${m.note}`);
    } catch (e) {
      console.error("[scheduler] nightly maintenance failed:", e);
    }
  };

  // first tick shortly after boot, then every 60 seconds
  setTimeout(tick, 5000);
  setInterval(tick, 60_000);
  console.log("[scheduler] CRM automation scheduler started (60s tick)");
}
