import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const prev = await db.deal.findUnique({ where: { id } });
    if (!prev) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    if ("title" in body) data.title = body.title;
    if ("value" in body) data.value = Number(body.value) || 0;
    if ("stage" in body) data.stage = body.stage;
    if ("probability" in body) data.probability = Math.max(0, Math.min(100, Number(body.probability)));
    if ("contactId" in body) data.contactId = body.contactId || null;
    if ("machineId" in body) data.machineId = body.machineId || null;
    if ("quantity" in body) data.quantity = Math.max(1, Number(body.quantity) || 1);
    if ("quoteNumber" in body) data.quoteNumber = body.quoteNumber?.trim() || null;
    if ("assignedToId" in body) data.assignedToId = body.assignedToId || null;
    if ("notes" in body) data.notes = body.notes || null;
    if ("expectedCloseDate" in body) data.expectedCloseDate = body.expectedCloseDate ? new Date(body.expectedCloseDate) : null;

    const closedStages = ["WON", "LOST"];
    if ("stage" in body && closedStages.includes(body.stage)) {
      if (!prev.closedAt) data.closedAt = new Date();
      if (body.stage === "WON") data.probability = 100;
      if (body.stage === "LOST") data.probability = 0;
    }
    if ("stage" in body && !closedStages.includes(body.stage)) data.closedAt = null;

    const deal = await db.deal.update({ where: { id }, data, include: { contact: true, assignedTo: true, machine: true } });

    if (body.stage && body.stage !== prev.stage) {
      await db.activity.create({
        data: { type: "STAGE_CHANGE", content: `Deal moved to ${body.stage} - ${deal.title}`, dealId: id, contactId: deal.contactId, userId: body.userId || null },
      });
    }
    return NextResponse.json(deal);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await db.deal.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
