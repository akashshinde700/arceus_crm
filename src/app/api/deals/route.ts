import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getActor } from "@/lib/admin";
import { pickTitle } from "@/lib/followup-guard";

const include = { contact: true, assignedTo: true, machine: true };

// Deal stages are a closed vocabulary - anything else is rejected.
const DEAL_STAGES = new Set(["NEW_ENQUIRY","REQUIREMENT","QUOTATION","NEGOTIATION","PO_ADVANCE","MANUFACTURING","DISPATCH_INSTALL","WON","LOST"]);

function pickStage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.trim().toUpperCase();
  return DEAL_STAGES.has(s) ? s : null;
}

export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see deals." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const stage = sp.get("stage");
  const assignedTo = sp.get("assignedTo");
  const contactId = sp.get("contactId");

  const where: Record<string, unknown> = {};
  const stageFilter = stage && stage !== "ALL" ? pickStage(stage) : null;
  if (stage && stage !== "ALL" && !stageFilter) {
    return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
  }
  if (stageFilter) where.stage = stageFilter;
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
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to create deals." }, { status: 403 });
  }
  try {
    const body = await req.json();
    const title = pickTitle(body.title);
    if (!title) return NextResponse.json({ error: "Title is required" }, { status: 400 });

    if (body.stage !== undefined && !pickStage(body.stage)) {
      return NextResponse.json({ error: "Unknown stage" }, { status: 400 });
    }
    const stage = (body.stage ? pickStage(body.stage) : null) ?? "NEW_ENQUIRY";
    // members create deals for themselves; admins may assign to anyone
    const requested = typeof body.assignedToId === "string" && body.assignedToId.trim() ? body.assignedToId.trim() : null;
    if (!actor.isAdmin && requested && requested !== actor.userId) {
      return NextResponse.json({ error: "Only admins can assign a deal to someone else." }, { status: 403 });
    }
    const assignedToId = actor.isAdmin ? requested : (requested ?? actor.userId ?? null);

    const value = Number(body.value);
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
    // deal + "CREATED" activity atomically - a half-written create would
    // strand a deal with no timeline entry (and the client would retry)
    const deal = await db.$transaction(async (tx) => {
      const created = await tx.deal.create({
        data: {
          title,
          value: Number.isFinite(value) && value > 0 ? value : 0,
          currency: typeof body.currency === "string" && body.currency.trim() ? body.currency.trim().slice(0, 8) : "INR",
          stage,
          probability: Math.max(0, Math.min(100, Number.isFinite(Number(body.probability)) ? Number(body.probability) : defaultProb[stage] ?? 20)),
          contactId: body.contactId || null,
          machineId: body.machineId || null,
          quantity: Math.max(1, Math.min(100000, Number(body.quantity) || 1)),
          quoteNumber: typeof body.quoteNumber === "string" && body.quoteNumber.trim() ? body.quoteNumber.trim().slice(0, 64) : null,
          assignedToId,
          expectedCloseDate: body.expectedCloseDate ? new Date(body.expectedCloseDate) : null,
          notes: typeof body.notes === "string" ? body.notes.slice(0, 5000) : null,
        },
        include,
      });
      await tx.activity.create({
        data: { type: "CREATED", content: `Deal created - ${created.title}`, dealId: created.id, contactId: created.contactId, userId: actor.userId },
      });
      return created;
    });
    return NextResponse.json(deal, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create" }, { status: 500 });
  }
}
