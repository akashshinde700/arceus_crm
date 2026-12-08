import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/**
 * GET    /api/clients/[id]  -> client detail + its prospects + hunt history
 * PATCH  /api/clients/[id]  -> update profile / outreach templates
 * DELETE /api/clients/[id]  -> remove client (prospects stay, unlinked)
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await db.clientProfile.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: { score: "desc" }, take: 200 },
      hunts: { orderBy: { startedAt: "desc" }, take: 20 },
    },
  });
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(client);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = await req.json();
    const existing = await db.clientProfile.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    for (const key of [
      "name",
      "website",
      "contactName",
      "contactEmail",
      "contactPhone",
      "about",
      "businessModel",
      "targetAudience",
      "icpBusinessTypes",
      "icpLocations",
      "pitchAngle",
      "senderName",
      "emailSubject",
      "emailBody",
      "waBody",
      "mediaUrl",
      "scrapeNote",
      // autopilot
      "outreachChannel",
    ]) {
      if (key in body) data[key] = body[key] === "" ? null : body[key];
    }
    if ("active" in body) data.active = Boolean(body.active);
    // autopilot numeric + boolean fields
    if ("autoHuntEnabled" in body) data.autoHuntEnabled = Boolean(body.autoHuntEnabled);
    if ("autoOutreachEnabled" in body) data.autoOutreachEnabled = Boolean(body.autoOutreachEnabled);
    for (const key of ["huntIntervalHours", "maxProspectsPerHunt", "minScore", "maxOutreachPerDay"]) {
      if (key in body) {
        const n = Number(body[key]);
        if (Number.isFinite(n) && n >= 0) data[key] = Math.round(n);
      }
    }
    // When autopilot hunt is switched on, run the first hunt right away and
    // clear the failure streak so self-healing bookkeeping starts fresh.
    if (data.autoHuntEnabled === true) {
      const existing = await db.clientProfile.findUnique({ where: { id } });
      if (existing && !existing.nextHuntAt) data.nextHuntAt = new Date();
      data.consecutiveHuntFailures = 0;
    }
    // When autopilot hunt is switched off, clear the pending slot.
    if (data.autoHuntEnabled === false) data.nextHuntAt = null;

    const client = await db.clientProfile.update({ where: { id }, data });
    return NextResponse.json(client);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update client" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    await db.clientProfile.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to delete client" }, { status: 500 });
  }
}
