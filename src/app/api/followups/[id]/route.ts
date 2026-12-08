import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if ("title" in body) data.title = body.title;
    if ("description" in body) data.description = body.description || null;
    if ("type" in body) data.type = body.type;
    if ("dueDate" in body) data.dueDate = new Date(body.dueDate);
    if ("priority" in body) data.priority = body.priority;
    if ("assignedToId" in body) data.assignedToId = body.assignedToId || null;
    if ("contactId" in body) data.contactId = body.contactId || null;
    if ("dealId" in body) data.dealId = body.dealId || null;

    if ("status" in body) {
      data.status = body.status;
      if (body.status === "COMPLETED") data.completedAt = new Date();
      if (body.status === "PENDING") data.completedAt = null;
    }

    const followUp = await db.followUp.update({
      where: { id },
      data,
      include: { contact: true, deal: true, assignedTo: true },
    });

    if (body.status === "COMPLETED") {
      await db.activity.create({
        data: {
          type: followUp.type,
          content: `Follow-up completed: ${followUp.title}`,
          contactId: followUp.contactId,
          dealId: followUp.dealId,
          userId: body.userId || followUp.assignedToId,
        },
      });
    }
    return NextResponse.json(followUp);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await db.followUp.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
