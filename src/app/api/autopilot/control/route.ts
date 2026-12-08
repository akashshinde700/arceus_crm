import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { invalidatePauseCache } from "@/lib/scheduler";

/**
 * AUTOPILOT CONTROL - the master kill-switch endpoint.
 *
 * GET  -> { paused }
 * POST -> { paused: boolean } pauses/resumes EVERY outbound engine:
 *         hunting, enrichment, outreach enrollment, touches/nudges,
 *         digest AI agents. Inbound auto-replies stay ON so customers
 *         always get an answer. Self-healing (reaper + auto-revive)
 *         keeps running while paused.
 */
export async function GET() {
  const s = await db.settings.findUnique({ where: { id: "default" }, select: { autopilotPaused: true } });
  return NextResponse.json({ paused: Boolean(s?.autopilotPaused) });
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json().catch(() => ({}));
    const paused = Boolean(body.paused);

    await db.settings.upsert({
      where: { id: "default" },
      update: { autopilotPaused: paused },
      create: { id: "default", autopilotPaused: paused },
    });
    invalidatePauseCache();

    await db.notification
      .create({
        data: {
          type: "SYSTEM",
          title: paused ? "Autopilot paused" : "Autopilot resumed",
          body: paused
            ? "Master pause ON - hunting, enrichment and outreach are idle. Customer auto-replies keep working. Press Resume whenever you want the engine back."
            : "Master pause OFF - the full engine (hunt -> enrich -> outreach -> follow-up) resumes on the next 60s tick automatically.",
        },
      })
      .catch(() => {});

    return NextResponse.json({ ok: true, paused });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to toggle autopilot" }, { status: 500 });
  }
}
