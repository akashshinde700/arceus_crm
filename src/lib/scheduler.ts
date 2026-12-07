import { db } from "@/lib/db";
import { runAutomations, maybeDailyDigest } from "@/lib/automations";
import { resumeCampaigns } from "@/lib/campaign-queue";
import { tickHunters } from "@/lib/ai-hunter";
import { tickClientAutomation } from "@/lib/client-automation";
import { tickEnrichment } from "@/lib/enrichment";
import { markSchedulerTick, reapStaleRuns } from "@/lib/autopilot-health";
import { bootstrapAutopilot, reviveAutopilot, runNightlyMaintenance } from "@/lib/maintenance";
import { runLeadUpkeep } from "@/lib/lead-groups";

/**
 * Background scheduler for the CRM automation engine (AUTOPILOT v3).
 *
 * ALWAYS ON (even when the master pause is on - these keep the machine honest):
 * - heartbeat + stale-run reaper
 * - auto-revive: paused hunters / client hunts come back after 24h with a
 *   clean slate (full self-healing, zero owner intervention)
 *
 * MASTER PAUSE (Settings.autopilotPaused) gates every OUTBOUND engine:
 * - campaign queue resume, follow-up automations (nudges / touches /
 *   re-approach), AI hunter ticks, client autopilot hunts + outreach,
 *   enrichment, daily digest + AI agents, nightly maintenance.
 * Inbound auto-replies keep answering customers - pausing hunting/sending
 * never leaves a customer's question hanging.
 *
 * - Self-starts: bootstraps settings + a starter hunter when none exist
 * Started once from src/instrumentation.ts (Node runtime only).
 */

const globalScheduler = globalThis as unknown as {
  __crmSchedulerStarted?: boolean;
};

/** Master pause check - tiny read, cached in-memory for 15s to keep ticks cheap. */
const globalPause = globalThis as unknown as {
  __crmPauseCache?: { value: boolean; at: number };
};
export function invalidatePauseCache(): void {
  globalPause.__crmPauseCache = undefined;
}
async function autopilotPaused(): Promise<boolean> {
  const cache = globalPause.__crmPauseCache;
  if (cache && Date.now() - cache.at < 15_000) return cache.value;
  try {
    const s = await db.settings.findUnique({ where: { id: "default" }, select: { autopilotPaused: true } });
    const value = Boolean(s?.autopilotPaused);
    globalPause.__crmPauseCache = { value, at: Date.now() };
    return value;
  } catch {
    return false; // DB hiccup - never silence the autopilot because of a read error
  }
}

export function startScheduler(): void {
  if (globalScheduler.__crmSchedulerStarted) return;
  globalScheduler.__crmSchedulerStarted = true;

  // self-start: guarantee settings + a starter hunter exist so the autopilot
  // is never idle on a fresh boot (runs once, guarded inside)
  void bootstrapAutopilot();

  let tickInFlight = false;
  const tick = async () => {
    if (tickInFlight) return;
    tickInFlight = true;
    try {
      markSchedulerTick();

    // always-on self-healing (not gated by the master pause)
    try {
      const reap = await reapStaleRuns();
      if (reap.total > 0) console.log(`[scheduler] health check reaped ${reap.total} stuck job(s)`);
    } catch (e) {
      console.error("[scheduler] reapStaleRuns failed:", e);
    }
    try {
      await reviveAutopilot();
    } catch (e) {
      console.error("[scheduler] reviveAutopilot failed:", e);
    }
    // lead types + campaign groups of 400 for new leads (sends nothing, so
    // it runs even while the autopilot is paused)
    try {
      await runLeadUpkeep();
    } catch (e) {
      console.error("[scheduler] lead upkeep failed:", e);
    }

    // master pause: everything below is OUTBOUND automation
    if (await autopilotPaused()) {
      console.log("[scheduler] autopilot paused - outbound engines idle (inbound auto-replies stay on)");
      return;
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
    } finally {
      tickInFlight = false;
    }
  };

  // first tick shortly after boot, then every 60 seconds
  setTimeout(tick, 5000);
  setInterval(tick, 60_000);
  console.log("[scheduler] CRM autopilot v3 started (60s tick, self-healing on)");
}
