import { db } from "@/lib/db";
import { hourInZone, configuredTzOffset, IST_TZ_OFFSET_MIN } from "@/lib/day-range";

/**
 * AUTOPILOT HEALTH ENGINE - keeps the 24/7 autopilot honest.
 *
 * Everything here is designed so the owner never has to babysit the machine:
 *
 * 1. SEND WINDOW     - inSendWindow() tells every sending engine (campaign
 *                      queue, nudges, touches) whether it is polite to send
 *                      right now. Outside the window the autopilot waits and
 *                      picks the work back up on the next scheduler tick, so
 *                      no message ever lands on a prospect's phone at 3 AM.
 *
 * 2. STALE RUN REAPER- if the server crashed mid-hunt, a HunterRun / ClientHunt
 *                      would stay RUNNING forever and block that hunter for
 *                      life. reapStaleRuns() reaps anything RUNNING for too
 *                      long, marks it FAILED, and lets the normal scheduler
 *                      retry naturally at the next interval.
 *
 * 3. HEARTBEAT       - the scheduler stamps globalThis on every tick so the
 *                      Dashboard Health panel can prove the engine is alive.
 */

/* --------------------------- HEARTBEAT --------------------------- */

const globalHealth = globalThis as unknown as {
  __crmSchedulerLastTick?: number;
  __crmLastReap?: { at: number; reaped: number };
};

export function markSchedulerTick(): void {
  globalHealth.__crmSchedulerLastTick = Date.now();
}

export function markReaped(count: number): void {
  globalHealth.__crmLastReap = { at: Date.now(), reaped: count };
}

export function schedulerHeartbeat(): { lastTickAt: number | null; ageSec: number | null; alive: boolean } {
  const last = globalHealth.__crmSchedulerLastTick ?? null;
  if (last === null) return { lastTickAt: null, ageSec: null, alive: false };
  const ageSec = Math.round((Date.now() - last) / 1000);
  // healthy = ticked within the last 3 minutes (tick runs every 60s)
  return { lastTickAt: last, ageSec, alive: ageSec <= 180 };
}

/* --------------------------- SEND WINDOW --------------------------- */

/** Current hour of day (0-23) in the CRM business timezone (CRM_TZ_OFFSET_MINUTES; IST fallback), regardless of server TZ. */
export function istHour(d = new Date()): number {
  return hourInZone(d);
}

export interface SendWindowSettings {
  sendWindowEnabled: boolean;
  sendWindowStartHour: number;
  sendWindowEndHour: number;
}

/**
 * True when it is polite to send outreach right now.
 * Window wraps midnight (e.g. 22 -> 6 is a valid overnight window).
 */
export function inSendWindow(s: SendWindowSettings | null | undefined, now = new Date()): boolean {
  if (!s || !s.sendWindowEnabled) return true;
  const start = Math.max(0, Math.min(23, s.sendWindowStartHour));
  const end = Math.max(0, Math.min(23, s.sendWindowEndHour));
  if (start === end) return true; // degenerate -> always allowed
  const h = istHour(now);
  if (start < end) return h >= start && h < end;
  return h >= start || h < end; // wraps midnight
}

/** Human label for the health panel / notifications. */
export function sendWindowLabel(s: SendWindowSettings | null | undefined): string {
  if (!s || !s.sendWindowEnabled) return "24x7 (no window)";
  const pad = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
  const zone = configuredTzOffset() === IST_TZ_OFFSET_MIN ? "IST" : `UTC${configuredTzOffset() <= 0 ? "+" : "-"}${Math.abs(configuredTzOffset() / 60)}`;
  return `${pad(s.sendWindowStartHour)}-${pad(s.sendWindowEndHour)} ${zone}`;
}

/* --------------------- FAILURE SELF-HEALING --------------------- */

const HUNTER_PAUSE_AFTER = 5; // consecutive failed runs before auto-pause
const CLIENT_DISABLE_AFTER = 3; // consecutive failed hunts before auto-hunt off

/**
 * Record a hunter run failure. After HUNTER_PAUSE_AFTER consecutive failures
 * the hunter is paused (enabled=false + autoPaused=true) so it stops burning
 * search/AI quota on a broken brief - with ONE owner notification.
 */
export async function noteHunterFailure(configId: string, configName: string, reason: string): Promise<void> {
  try {
    const cfg = await db.hunterConfig.findUnique({
      where: { id: configId },
      select: { id: true, name: true, enabled: true, consecutiveFailures: true },
    });
    if (!cfg) return;
    const fails = (cfg.consecutiveFailures || 0) + 1;
    if (fails >= HUNTER_PAUSE_AFTER && cfg.enabled) {
      await db.hunterConfig.update({
        where: { id: configId },
        data: { consecutiveFailures: fails, autoPaused: true, enabled: false, nextRunAt: null },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Hunter auto-paused: ${configName || cfg.name}`,
          body: `${fails} consecutive runs failed, so the autopilot paused this hunter to protect quota. Last error: ${reason.slice(0, 160)}. It auto-revives with a clean slate after 24h - or re-enable it now from the AI Hunter page.`,
        },
      });
    } else {
      await db.hunterConfig.update({ where: { id: configId }, data: { consecutiveFailures: fails } }).catch(() => {});
    }
  } catch (e) {
    console.error("[autopilot-health] noteHunterFailure failed:", e);
  }
}

/** A successful run clears the failure streak and the auto-pause flag. */
export async function noteHunterSuccess(configId: string): Promise<void> {
  try {
    await db.hunterConfig
      .update({ where: { id: configId }, data: { consecutiveFailures: 0, autoPaused: false } })
      .catch(() => {});
  } catch {
    // non-critical
  }
}

/**
 * Record a client hunt failure. After CLIENT_DISABLE_AFTER consecutive
 * failures the client's auto-hunt is switched off (outreach templates and
 * data are kept) so a broken ICP/website never loops failures all week.
 */
export async function noteClientHuntFailure(clientId: string, clientName: string, reason: string): Promise<void> {
  try {
    const client = await db.clientProfile.findUnique({
      where: { id: clientId },
      select: { id: true, name: true, autoHuntEnabled: true, consecutiveHuntFailures: true },
    });
    if (!client) return;
    const fails = (client.consecutiveHuntFailures || 0) + 1;
    if (fails >= CLIENT_DISABLE_AFTER && client.autoHuntEnabled) {
      // nextHuntAt doubles as the 24h REVIVE SLOT - reviveAutopilot()
      // re-enables auto-hunt with a clean slate when the slot arrives.
      await db.clientProfile.update({
        where: { id: clientId },
        data: { consecutiveHuntFailures: fails, autoHuntEnabled: false, nextHuntAt: new Date(Date.now() + 24 * 3_600_000) },
      });
      await db.notification.create({
        data: {
          type: "SYSTEM",
          title: `Auto-hunt paused: ${clientName || client.name}`,
          body: `${fails} consecutive hunts failed, so auto-hunt was paused for 24h. Last error: ${reason.slice(0, 160)}. The autopilot auto-revives it with a clean slate tomorrow - or turn Auto Hunt back on sooner from the client's Autopilot tab.`,
        },
      });
    } else {
      await db.clientProfile.update({ where: { id: clientId }, data: { consecutiveHuntFailures: fails } }).catch(() => {});
    }
  } catch (e) {
    console.error("[autopilot-health] noteClientHuntFailure failed:", e);
  }
}

/** A successful client hunt clears the failure streak. */
export async function noteClientHuntSuccess(clientId: string): Promise<void> {
  try {
    await db.clientProfile
      .update({ where: { id: clientId }, data: { consecutiveHuntFailures: 0 } })
      .catch(() => {});
  } catch {
    // non-critical
  }
}

/* ------------------------- STALE RUN REAPER ------------------------- */

// A hunt is heavy (search + AI) but never legitimately runs longer than this.
const STALE_RUN_MS = 45 * 60_000;
const STALE_SCRAPE_MS = 45 * 60_000;

export interface ReapResult {
  hunterRuns: number;
  clientHunts: number;
  clientScrapes: number;
  total: number;
}

/**
 * Reap every stuck RUNNING job. Called on every scheduler tick.
 * Each reaped job notifies the owner once (the FAILED status itself prevents
 * repeat notifications - the next scheduled run starts clean).
 */
export async function reapStaleRuns(): Promise<ReapResult> {
  const cutoff = new Date(Date.now() - STALE_RUN_MS);
  const scrapeCutoff = new Date(Date.now() - STALE_SCRAPE_MS);
  const result: ReapResult = { hunterRuns: 0, clientHunts: 0, clientScrapes: 0, total: 0 };

  // 1. AI Hunter runs stuck in RUNNING (crashed mid-hunt)
  const staleRuns = await db.hunterRun
    .findMany({ where: { status: "RUNNING", startedAt: { lt: cutoff } }, select: { id: true, config: { select: { id: true, name: true } } } })
    .catch(() => []);
  for (const run of staleRuns) {
    await db.hunterRun
      .update({
        where: { id: run.id },
        data: { status: "FAILED", error: "Run timed out (45m) - reaped by autopilot health check", finishedAt: new Date() },
      })
      .catch(() => {});
    if (run.config) {
      // a timed-out run is still a failure - it counts toward the auto-pause streak
      await noteHunterFailure(run.config.id, run.config.name, "Run timed out (45m)");
    }
    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: `Stuck hunter run reaped (${run.config?.name || "hunter"})`,
          body: "The run was stuck RUNNING for over 45 minutes (server restart mid-hunt). It was marked FAILED and the hunter will retry at its next scheduled slot automatically.",
        },
      })
      .catch(() => {});
    result.hunterRuns++;
  }

  // 2. Client hunts stuck in RUNNING
  const staleHunts = await db.clientHunt
    .findMany({ where: { status: "RUNNING", startedAt: { lt: cutoff } }, select: { id: true, client: { select: { id: true, name: true } } } })
    .catch(() => []);
  for (const hunt of staleHunts) {
    await db.clientHunt
      .update({
        where: { id: hunt.id },
        data: { status: "FAILED", error: "Hunt timed out (45m) - reaped by autopilot health check", finishedAt: new Date() },
      })
      .catch(() => {});
    if (hunt.client) {
      await noteClientHuntFailure(hunt.client.id, hunt.client.name, "Hunt timed out (45m)");
    }
    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: `Stuck client hunt reaped (${hunt.client?.name || "client"})`,
          body: "The hunt was stuck RUNNING for over 45 minutes. Marked FAILED - the autopilot books the next hunt slot as usual.",
        },
      })
      .catch(() => {});
    result.clientHunts++;
  }

  // 3. Client website scrape stuck in RUNNING
  const staleScrapes = await db.clientProfile
    .findMany({ where: { scrapeStatus: "RUNNING", updatedAt: { lt: scrapeCutoff } }, select: { id: true, name: true } })
    .catch(() => []);
  for (const c of staleScrapes) {
    await db.clientProfile
      .update({ where: { id: c.id }, data: { scrapeStatus: "FAILED", scrapeNote: "Scrape timed out - reaped by autopilot health check" } })
      .catch(() => {});
    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: `Stuck website scrape reaped (${c.name})`,
          body: "The client website analysis was stuck RUNNING for over 45 minutes. Marked FAILED - press Re-analyze on the client to try again.",
        },
      })
      .catch(() => {});
    result.clientScrapes++;
  }

  result.total = result.hunterRuns + result.clientHunts + result.clientScrapes;
  if (result.total > 0) markReaped(result.total);
  return result;
}
