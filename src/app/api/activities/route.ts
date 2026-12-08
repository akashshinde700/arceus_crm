import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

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
    include: { user: true, contact: { select: { id: true, name: true, company: true } }, deal: { select: { id: true, title: true } } },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return NextResponse.json(activities);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.type || !body.content) return NextResponse.json({ error: "type and content are required" }, { status: 400 });
    const activity = await db.activity.create({
      data: {
        type: body.type,
        content: body.content,
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        userId: body.userId || null,
      },
      include: { user: true, contact: { select: { id: true, name: true } } },
    });
    return NextResponse.json(activity, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
