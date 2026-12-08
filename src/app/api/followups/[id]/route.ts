import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import {
  canScheduleOnLead,
  canTouchFollowUp,
  followUpActor,
  pickDescription,
  pickStatus,
  pickTitle,
} from "@/lib/followup-guard";
import { pickPriority, pickType } from "@/lib/followup-plan";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await followUpActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  try {
    const body = await req.json();
    const existing = await db.followUp.findUnique({ where: { id }, select: { id: true, assignedToId: true } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!canTouchFollowUp(actor, existing)) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const data: Record<string, unknown> = {};
    if ("title" in body) {
      const title = pickTitle(body.title);
      if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });
      data.title = title;
    }
    if ("description" in body) data.description = pickDescription(body.description);
    if ("type" in body) data.type = pickType(body.type);
    if ("dueDate" in body) {
      const dueDate = new Date(typeof body.dueDate === "string" || typeof body.dueDate === "number" ? body.dueDate : NaN);
      if (Number.isNaN(dueDate.getTime())) {
        return NextResponse.json({ error: "Pick a valid date and time" }, { status: 400 });
      }
      data.dueDate = dueDate;
    }
    if ("priority" in body) data.priority = pickPriority(body.priority);
    // handing a follow-up to someone else is an admin decision (same as chats)
    if ("assignedToId" in body) {
      if (!actor.isAdmin) {
        return NextResponse.json({ error: "Only admins can reassign follow-ups" }, { status: 403 });
      }
      data.assignedToId = body.assignedToId || null;
    }
    if ("contactId" in body) {
      if (body.contactId) {
        const contact = await db.contact.findUnique({
          where: { id: String(body.contactId) },
          select: { assignedToId: true },
        });
        if (!contact) return NextResponse.json({ error: "Lead not found" }, { status: 404 });
        if (!canScheduleOnLead(actor, contact)) {
          return NextResponse.json({ error: "You can only attach follow-ups to your own leads." }, { status: 403 });
        }
        data.contactId = String(body.contactId);
      } else {
        data.contactId = null;
      }
    }
    if ("dealId" in body) data.dealId = body.dealId ? String(body.dealId) : null;

    if ("status" in body) {
      const status = pickStatus(body.status);
      if (!status) {
        return NextResponse.json({ error: "Status must be PENDING or COMPLETED" }, { status: 400 });
      }
      data.status = status;
      if (status === "COMPLETED") data.completedAt = new Date();
      if (status === "PENDING") data.completedAt = null;
    }

    const followUp = await db.followUp.update({
      where: { id },
      data,
      include: { contact: true, deal: true, assignedTo: true },
    });

    if (data.status === "COMPLETED") {
      await db.activity.create({
        data: {
          type: followUp.type,
          content: `Follow-up completed: ${followUp.title}`,
          contactId: followUp.contactId,
          dealId: followUp.dealId,
          userId: actor.userId ?? followUp.assignedToId,
        },
      });
    }
    return NextResponse.json(followUp);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const actor = await followUpActor(req);
  if (actor instanceof NextResponse) return actor;
  const { id } = await params;
  const existing = await db.followUp.findUnique({ where: { id }, select: { id: true, assignedToId: true } });
  if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!canTouchFollowUp(actor, existing)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  await db.followUp.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
