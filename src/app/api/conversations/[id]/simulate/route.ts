import { NextRequest, NextResponse } from "next/server";
import { canSeeConversation } from "@/lib/inbox-scope";
import { getActor } from "@/lib/admin";
import { db } from "@/lib/db";
import { handleInboundMessage } from "@/lib/auto-reply";

/**
 * POST /api/conversations/[id]/simulate
 * Demo & testing endpoint - injects a synthetic customer reply into the thread
 * through the FULL auto-reply engine (rules -> AI -> logging), exactly like a
 * real webhook message. Body: { body: string, mediaUrl?, fromName? }
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // fake-customer injection runs the full auto-reply engine - owner/manager only
  const actor = await getActor(req);
  if (!actor.isAdmin) return NextResponse.json({ error: "Only an admin can simulate customer messages." }, { status: 403 });
  if (!(await canSeeConversation(req, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const payload = (await req.json().catch(() => ({}))) as { body?: string; mediaUrl?: string; fromName?: string };
  const text = (payload.body || "").trim();
  if (!text) return NextResponse.json({ error: "Message body is required" }, { status: 400 });

  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { contact: { select: { name: true } } },
  });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const result = await handleInboundMessage({
    channel: conversation.channel === "EMAIL" ? "EMAIL" : "WHATSAPP",
    identifier: conversation.identifier,
    body: text,
    fromName: payload.fromName || conversation.contact?.name || null,
    mediaUrl: payload.mediaUrl || null,
    externalId: `sim-${Date.now()}`,
  });

  return NextResponse.json(result, { status: 201 });
}
