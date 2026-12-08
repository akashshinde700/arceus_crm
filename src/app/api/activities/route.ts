import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const contactId = sp.get("contactId");
  const dealId = sp.get("dealId");
  const limit = Math.min(Number(sp.get("limit")) || 30, 100);

  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  if (dealId) where.dealId = dealId;

  const activities = await db.activity.findMany({
    where,
    include: { user: { select: { id: true, name: true, color: true, role: true } }, contact: { select: { id: true, name: true, company: true } }, deal: { select: { id: true, title: true } } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return NextResponse.json(activities);
}

export async function POST(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to log activity." }, { status: 403 });
  }
  try {
    const body = await req.json();
    const type = typeof body.type === "string" ? body.type.trim().toUpperCase().slice(0, 40) : "";
    const content = typeof body.content === "string" ? body.content.trim().slice(0, 2000) : "";
    if (!type || !content) return NextResponse.json({ error: "type and content are required" }, { status: 400 });
    const activity = await db.activity.create({
      data: {
        type,
        content,
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        userId: actor.userId,
      },
      include: { user: { select: { id: true, name: true, color: true, role: true } }, contact: { select: { id: true, name: true } } },
    });
    return NextResponse.json(activity, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
