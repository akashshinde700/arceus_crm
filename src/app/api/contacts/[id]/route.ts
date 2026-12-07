import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { getActor, forbidden } from "@/lib/admin";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const contact = await db.contact.findUnique({
    where: { id },
    include: {
      assignedTo: true,
      deals: { include: { assignedTo: true, machine: true }, orderBy: { updatedAt: "desc" } },
      followUps: { include: { assignedTo: true }, orderBy: { dueDate: "asc" } },
      activities: { include: { user: true }, orderBy: { createdAt: "desc" }, take: 50 },
      emailLogs: { orderBy: { createdAt: "desc" }, take: 20 },
      whatsappLogs: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!contact) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(contact);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const prev = await db.contact.findUnique({ where: { id } });
    if (!prev) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    for (const key of ["name", "email", "phone", "company", "position", "source", "status", "tags", "city", "address", "website", "notes", "machineInterest", "assignedToId"]) {
      if (key in body) data[key] = body[key] === "" ? null : body[key];
    }
    // Re-assigning a lead is admin-only; an unchanged value (forms that send
    // the whole record back) is fine for everyone.
    if ("assignedToId" in data && (data.assignedToId ?? null) !== (prev.assignedToId ?? null) && !(await getActor(req)).isAdmin) {
      return forbidden("Only an admin can assign leads.");
    }
    if ("rating" in body) data.rating = Number(body.rating);
    if ("score" in body) data.score = Number(body.score);

    // --- Not-Interested / suppression engine ---
    // Marking a lead LOST => stop ALL automated email/WhatsApp from now on.
    // Leaving LOST (re-approach) => clear the suppression.
    if (data.status === "LOST" && prev.status !== "LOST") {
      data.doNotContact = true;
      data.notInterestedAt = new Date();
      data.cooldownNotified = false;
    }
    if (prev.status === "LOST" && typeof data.status === "string" && data.status !== "LOST") {
      data.doNotContact = false;
      data.notInterestedAt = null;
      data.cooldownNotified = false;
    }

    const contact = await db.contact.update({ where: { id }, data, include: { assignedTo: true } });

    if (body.status && body.status !== prev.status) {
      await db.activity.create({
        data: { type: "STATUS_CHANGE", content: `Lead status changed to ${body.status} - ${contact.name}`, contactId: id, userId: body.userId || null },
      });
    }
    return NextResponse.json(contact);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  await db.contact.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
