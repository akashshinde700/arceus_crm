import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { pickTitle } from "@/lib/followup-guard";

const DEAL_STAGES = new Set(["NEW_ENQUIRY","REQUIREMENT","QUOTATION","NEGOTIATION","PO_ADVANCE","MANUFACTURING","DISPATCH_INSTALL","WON","LOST"]);
const CLOSED_STAGES = ["WON", "LOST"];

function pickStage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim().toUpperCase();
  return DEAL_STAGES.has(s) ? s : null;
}

/** Members may work deals assigned to them (or unassigned); admins work any deal. */
function canTouchDeal(actor: { isAdmin: boolean; userId: string | null }, deal: { assignedToId: string | null }): boolean {
  if (actor.isAdmin) return true;
  return !deal.assignedToId || deal.assignedToId === actor.userId;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to update deals." }, { status: 403 });
  }
  const { id } = await params;
  try {
    const body = await req.json();
    const prev = await db.deal.findUnique({ where: { id } });
    if (!prev) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!canTouchDeal(actor, prev)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if ("title" in body) {
      const title = pickTitle(body.title);
      if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
      data.title = title;
    }
    if ("value" in body) {
      const value = Number(body.value);
      data.value = Number.isFinite(value) && value > 0 ? value : 0;
    }
    if ("stage" in body) {
      const stage = pickStage(body.stage);
      if (!stage) return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
      data.stage = stage;
    }
    if ("probability" in body) {
      const p = Number(body.probability);
      data.probability = Math.max(0, Math.min(100, Number.isFinite(p) ? p : 0));
    }
    if ("contactId" in body) data.contactId = body.contactId || null;
    if ("machineId" in body) data.machineId = body.machineId || null;
    if ("quantity" in body) data.quantity = Math.max(1, Math.min(100000, Number(body.quantity) || 1));
    if ("quoteNumber" in body) data.quoteNumber = typeof body.quoteNumber === "string" && body.quoteNumber.trim() ? body.quoteNumber.trim().slice(0, 64) : null;
    // handing the deal to someone else is an admin decision (same as follow-ups and chats)
    if ("assignedToId" in body) {
      if (!actor.isAdmin) {
        return NextResponse.json({ error: "Only admins can reassign deals" }, { status: 403 });
      }
      data.assignedToId = body.assignedToId || null;
    }
    if ("notes" in body) data.notes = typeof body.notes === "string" ? body.notes.slice(0, 5000) : null;
    if ("expectedCloseDate" in body) {
      const d = body.expectedCloseDate ? new Date(body.expectedCloseDate) : null;
      if (d && Number.isNaN(d.getTime())) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
      data.expectedCloseDate = d;
    }

    const closedStages = CLOSED_STAGES;
    if ("stage" in body && closedStages.includes(data.stage as string)) {
      if (!prev.closedAt) data.closedAt = new Date();
      if (data.stage === "WON") data.probability = 100;
      if (data.stage === "LOST") data.probability = 0;
    }
    if ("stage" in body && !closedStages.includes(data.stage as string)) data.closedAt = null;

    const deal = await db.deal.update({ where: { id }, data, include: { contact: true, assignedTo: true, machine: true } });

    if (data.stage && data.stage !== prev.stage) {
      await db.activity.create({
        data: { type: "STAGE_CHANGE", content: `Deal moved to ${data.stage} - ${deal.title}`, dealId: id, contactId: deal.contactId, userId: actor.userId },
      });
    }
    return NextResponse.json(deal);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // deleting a deal is destructive and cascades to its activities - admins only
  const actor = await getActor(req);
  if (!actor.isAdmin) {
    return NextResponse.json({ error: "Only admins can delete deals" }, { status: 403 });
  }
  const { id } = await params;
  const prev = await db.deal.findUnique({ where: { id }, select: { id: true, title: true } });
  if (!prev) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await db.deal.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
