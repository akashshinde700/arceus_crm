import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor, forbidden } from "@/lib/admin";

const include = { assignedTo: true };

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const search = sp.get("search")?.trim();
  const status = sp.get("status");
  const source = sp.get("source");
  const assignedTo = sp.get("assignedTo");

  const where: Record<string, unknown> = {};
  if (status && status !== "ALL") where.status = status;
  if (source && source !== "ALL") where.source = source;
  if (assignedTo && assignedTo !== "ALL") where.assignedToId = assignedTo;
  if (search) {
    where.OR = [
      { name: { contains: search } },
      { email: { contains: search } },
      { phone: { contains: search } },
      { company: { contains: search } },
      { city: { contains: search } },
      { tags: { contains: search } },
      { machineInterest: { contains: search } },
    ];
  }

  const contacts = await db.contact.findMany({
    where,
    include,
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  return NextResponse.json(contacts);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.name?.trim()) {
      return NextResponse.json({ error: "Name is required" }, { status: 400 });
    }
    // Non-admins cannot hand a new lead to someone else: it stays with them.
    const actor = await getActor(req);
    const assignedToId = actor.isAdmin ? body.assignedToId || null : actor.userId;
    const contact = await db.contact.create({
      data: {
        name: body.name.trim(),
        email: body.email || null,
        phone: body.phone || null,
        company: body.company || null,
        position: body.position || null,
        source: body.source || "MANUAL",
        status: body.status || "NEW",
        tags: body.tags || "",
        city: body.city || null,
        address: body.address || null,
        website: body.website || null,
        rating: Number(body.rating) || 3,
        score: Number(body.score) || 50,
        machineInterest: body.machineInterest?.trim() || null,
        notes: body.notes || null,
        assignedToId,
      },
      include,
    });
    await db.activity.create({
      data: {
        type: "CREATED",
        content: `Lead created - ${contact.name}`,
        contactId: contact.id,
        userId: body.userId || contact.assignedToId,
      },
    });
    return NextResponse.json(contact, { status: 201 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create" }, { status: 500 });
  }
}
