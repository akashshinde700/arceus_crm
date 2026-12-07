import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { tickClientAutomation, remainingOutreachBudget } from "@/lib/client-automation";
import { smtpConfigured } from "@/lib/mailer";
import { waConfigured } from "@/lib/evolution";

/**
 * GET  /api/clients/autopilot  -> live autopilot status for all clients
 * POST /api/clients/autopilot  -> force one autopilot tick right now
 *                                 (optional body: { clientId?: string })
 */
export async function GET() {
  const settings = await db.settings.findUnique({ where: { id: "default" } });
  const clients = await db.clientProfile.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      autoHuntEnabled: true,
      huntIntervalHours: true,
      maxProspectsPerHunt: true,
      minScore: true,
      autoOutreachEnabled: true,
      outreachChannel: true,
      maxOutreachPerDay: true,
      outreachSentToday: true,
      outreachDayStamp: true,
      nextHuntAt: true,
      lastHuntAt: true,
      scrapeStatus: true,
      _count: { select: { contacts: true, hunts: true } },
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({
    emailReady: smtpConfigured(settings),
    waReady: waConfigured(settings),
    clients: clients.map((c) => ({
      ...c,
      outreachRemainingToday: remainingOutreachBudget(c),
    })),
  });
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  if (body?.clientId) {
    // nudge one client's nextHuntAt so the next tick picks it up immediately
    const client = await db.clientProfile.findUnique({ where: { id: String(body.clientId) } });
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });
    if (client.autoHuntEnabled) {
      await db.clientProfile.update({ where: { id: client.id }, data: { nextHuntAt: new Date() } });
    }
  }
  // Run one tick synchronously (starts at most 1 hunt; outreach enrolls fast)
  await tickClientAutomation();
  return NextResponse.json({ ok: true, note: "Autopilot tick executed" });
}
