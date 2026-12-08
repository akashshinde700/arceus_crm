import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin";
import { enrichmentStatus } from "@/lib/enrichment";
import { schedulerHeartbeat, inSendWindow, sendWindowLabel, istHour } from "@/lib/autopilot-health";

/**
 * GET /api/autopilot/health
 * One call = full autopilot health snapshot for the Dashboard panel:
 * heartbeat, quiet send window, live hunts, campaign queue depth,
 * enrichment backlog, 24h failures and every auto-paused component.
 */
export async function GET(req: NextRequest) {
  // operational internals (queue depths, client names, hunt failures) are owner data
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  const now = new Date();

  const [
    heart,
    enrich,
    runningHunterRuns,
    runningClientHunts,
    runningCampaigns,
    pendingMessages,
    failedRuns24h,
    failedMessages24h,
    pausedHunters,
    strugglingClients,
    scheduledHunters,
    autopilotClients,
    unreadChats,
    overdueFollowUps,
    suppressed7d,
    deadEndLeads,
    hotReplies24h,
    staleDeals,
    duplicates7d,
    backupsTaken,
  ] = await Promise.all([
    Promise.resolve(schedulerHeartbeat()),
    enrichmentStatus().catch(() => null),
    db.hunterRun.count({ where: { status: "RUNNING" } }),
    db.clientHunt.count({ where: { status: "RUNNING" } }),
    db.campaign.count({ where: { status: "RUNNING" } }),
    db.campaignMessage.count({ where: { status: "PENDING" } }),
    db.hunterRun.count({ where: { status: "FAILED", startedAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
    db.campaignMessage.count({ where: { status: "FAILED", createdAt: { gte: new Date(now.getTime() - 86_400_000) } } }),
    db.hunterConfig.findMany({
      where: { autoPaused: true },
      select: { id: true, name: true, consecutiveFailures: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    db.clientProfile.findMany({
      where: { consecutiveHuntFailures: { gte: 2 } },
      select: { id: true, name: true, consecutiveHuntFailures: true, autoHuntEnabled: true, scrapeStatus: true },
      orderBy: { updatedAt: "desc" },
      take: 10,
    }),
    db.hunterConfig.count({ where: { enabled: true, autoPaused: false, nextRunAt: { not: null } } }),
    db.clientProfile.findMany({
      where: { active: true },
      select: { id: true, name: true, autoHuntEnabled: true, autoOutreachEnabled: true, nextHuntAt: true, outreachSentToday: true, maxOutreachPerDay: true, outreachDayStamp: true },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    db.conversation.count({ where: { unread: { gt: 0 }, status: "OPEN" } }),
    db.followUp.count({ where: { status: "PENDING", dueDate: { lt: now } } }),
    db.contact.count({ where: { doNotContact: true, updatedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } }),
    db.contact.count({
      where: {
        status: "NEW",
        doNotContact: false,
        enrichAttempts: { gte: 3 },
        OR: [{ email: null }, { email: "" }],
        AND: [{ OR: [{ phone: null }, { phone: "" }] }],
      },
    }),
    db.chatMessage.count({
      where: {
        direction: "IN",
        createdAt: { gte: new Date(now.getTime() - 86_400_000) },
        conversation: { contact: { status: "QUALIFIED" } },
      },
    }),
    // autopilot v3: stale pipeline deals + dedup + backup bookkeeping
    db.deal.count({ where: { stage: { notIn: ["WON", "LOST"] }, updatedAt: { lt: new Date(now.getTime() - 7 * 86_400_000) } } }),
    db.contact.count({ where: { tags: { contains: "duplicate" }, updatedAt: { gte: new Date(now.getTime() - 7 * 86_400_000) } } }),
    db.contact.count({ where: { createdAt: { gte: new Date(now.getTime() - 7 * 86_400_000) }, tags: { contains: "ai-hunter" } } }),
  ]);

  const dayStamp = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

  return NextResponse.json({
    heartbeat: heart,
    paused: Boolean(settings?.autopilotPaused),
    lastBackupDate: settings?.lastBackupDate || null,
    sendWindow: {
      enabled: settings?.sendWindowEnabled ?? true,
      label: sendWindowLabel(settings),
      open: inSendWindow(settings, now),
      currentIstHour: istHour(now),
    },
    hunts: {
      runningHunterRuns,
      runningClientHunts,
      scheduledHunters,
    },
    queue: {
      runningCampaigns,
      pendingMessages,
    },
    enrichment: enrich
      ? { enabled: enrich.enabled, pending: enrich.pending, enrichedTotal: enrich.enrichedTotal, running: enrich.running }
      : null,
    failures24h: { hunterRuns: failedRuns24h, messages: failedMessages24h },
    pausedHunters,
    strugglingClients,
    review: {
      unreadChats,
      overdueFollowUps,
      suppressed7d,
      deadEndLeads,
      hotReplies24h,
      staleDeals,
      duplicates7d,
      hunted7d: backupsTaken,
    },
    clients: autopilotClients.map((c) => ({
      ...c,
      outreachRemainingToday:
        c.outreachDayStamp === dayStamp ? Math.max(0, c.maxOutreachPerDay - c.outreachSentToday) : c.maxOutreachPerDay,
    })),
  });
}
