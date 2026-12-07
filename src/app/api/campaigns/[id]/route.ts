import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { kickCampaign } from "@/lib/campaign-queue";
import { getActor, forbidden } from "@/lib/admin";
import { disconnectedMessage, numberState } from "@/lib/campaign-sender";

/** Admins handle every campaign; everyone else only the campaigns they started. */
async function mayHandle(req: NextRequest, campaign: { createdById: string | null }): Promise<boolean> {
  const actor = await getActor(req);
  return actor.isAdmin || (actor.userId !== null && campaign.createdById === actor.userId);
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await db.campaign.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true, color: true } },
      messages: {
        orderBy: { createdAt: "asc" },
        take: 500,
        include: { contact: { select: { id: true, name: true, company: true, status: true } } },
      },
    },
  });
  if (!campaign || !(await mayHandle(req, campaign))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(campaign);
}

/** Pause / resume / cancel / retry-failed a campaign. */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const action = body.action as string;

  const campaign = await db.campaign.findUnique({ where: { id } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(await mayHandle(req, campaign))) return forbidden("Only the person who started this campaign (or an admin) can change it.");

  // restarting a campaign tied to a person's number needs that number linked
  if ((action === "resume" || action === "retry-failed") && campaign.channel === "WHATSAPP" && campaign.waInstance) {
    const state = await numberState(campaign.waInstance);
    if (state && state !== "open") return NextResponse.json({ error: disconnectedMessage(state) }, { status: 409 });
  }

  if (action === "pause") {
    const updated = await db.campaign.update({ where: { id }, data: { status: "PAUSED" } });
    return NextResponse.json(updated);
  }

  if (action === "resume") {
    const pending = await db.campaignMessage.count({ where: { campaignId: id, status: "PENDING" } });
    const updated = await db.campaign.update({
      where: { id },
      data: { status: pending > 0 ? "RUNNING" : "COMPLETED", completedAt: pending > 0 ? null : new Date() },
    });
    if (pending > 0) kickCampaign(id);
    return NextResponse.json(updated);
  }

  if (action === "cancel") {
    await db.campaignMessage.updateMany({ where: { campaignId: id, status: "PENDING" }, data: { status: "SKIPPED", error: "Campaign cancelled" } });
    const updated = await db.campaign.update({ where: { id }, data: { status: "CANCELLED", completedAt: new Date() } });
    return NextResponse.json(updated);
  }

  if (action === "retry-failed") {
    const failed = await db.campaignMessage.findMany({ where: { campaignId: id, status: "FAILED" }, select: { id: true } });
    await db.campaignMessage.updateMany({ where: { campaignId: id, status: "FAILED" }, data: { status: "PENDING", error: null } });
    const updated = await db.campaign.update({
      where: { id },
      data: { status: "RUNNING", failed: 0, completedAt: null, sent: Math.max(0, campaign.sent) },
    });
    kickCampaign(id);
    return NextResponse.json({ ...updated, retried: failed.length });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const campaign = await db.campaign.findUnique({ where: { id }, select: { createdById: true } });
  if (!campaign) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!(await mayHandle(req, campaign))) return forbidden("Only the person who started this campaign (or an admin) can delete it.");
  await db.campaign.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
