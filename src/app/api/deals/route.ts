import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

const include = { contact: true, assignedTo: true, machine: true };

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const stage = sp.get("stage");
  const assignedTo = sp.get("assignedTo");
  const contactId = sp.get("contactId");

  const where: Record<string, unknown> = {};
  if (stage && stage !== "ALL") where.stage = stage;
  if (assignedTo && assignedTo !== "ALL") where.assignedToId = assignedTo;
  if (contactId) where.contactId = contactId;

  const deals = await db.deal.findMany({
    where,
    include,
    orderBy: { updatedAt: "desc" },
    take: 500,
  });
  return NextResponse.json(deals);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.title?.trim()) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    const stage = body.stage || "NEW_ENQUIRY";
    const defaultProb: Record<string, number> = {
      NEW_ENQUIRY: 15,
      REQUIREMENT: 30,
      QUOTATION: 45,
      NEGOTIATION: 60,
      PO_ADVANCE: 80,
      MANUFACTURING: 90,
      DISPATCH_INSTALL: 95,
      WON: 100,
      LOST: 0,
    };
    const deal = await db.deal.create({
      data: {
        title: body.title.trim(),
        value: Number(body.value) || 0,
        currency: body.currency || "INR",
        stage,
        probability: body.probability ?? defaultProb[stage] ?? 20,
        contactId: body.contactId || null,
        machineId: body.machineId || null,
        quantity: Math.max(1, Number(body.quantity) || 1),
        quoteNumber: body.quoteNumber?.trim() || null,
        assignedToId: body.assignedToId || null,
        expectedCloseDate: body.expectedCloseDate ? new Date(body.expectedCloseDate) : null,
        notes: body.notes || null,
      },
      include,
    });
    await db.activity.create({
      data: { type: "CREATED", content: `Deal created - ${deal.title}`, dealId: deal.id, contactId: deal.contactId, userId: body.userId || null },
    });
    return NextResponse.json(deal, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
