import { runAutomations } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";
import { tickHunters } from "@/lib/ai-hunter";
import { tickClientAutomation } from "@/lib/client-automation";

/**
 * Background scheduler for the CRM automation engine.
 * - Resumes any RUNNING campaign queues (survives restarts)
 * - Runs follow-up / cool-down automations every 60s
 * - Starts due AI Hunter runs (autonomous lead hunting) every 60s
 * - Starts due Client Autopilot hunts + auto outreach every 60s
 * Started once from src/instrumentation.ts (Node runtime only).
 */

const globalScheduler = globalThis as unknown as {
  __crmSchedulerStarted?: boolean;
};

export function startScheduler(): void {
  if (globalScheduler.__crmSchedulerStarted) return;
  globalScheduler.__crmSchedulerStarted = true;

  const tick = async () => {
    try {
      const resumed = await resumeCampaigns();
      if (resumed > 0) console.log(`[scheduler] resumed ${resumed} campaign queue(s)`);
    } catch (e) {
      console.error("[scheduler] resumeCampaigns failed:", e);
    }
    try {
      const r = await runAutomations();
      if (r.ownerAlerts || r.customerNudges.length || r.cooldownReady) {
        console.log(
          `[scheduler] automations: ownerAlerts=${r.ownerAlerts} nudges=${r.customerNudges.length} cooldown=${r.cooldownReady}`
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
  };

  // first tick shortly after boot, then every 60 seconds
  setTimeout(tick, 5000);
  setInterval(tick, 60_000);
  console.log("[scheduler] CRM automation scheduler started (60s tick)");
}
