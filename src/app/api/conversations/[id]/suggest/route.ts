import { NextRequest, NextResponse } from "next/server";
import { canSeeConversation } from "@/lib/inbox-scope";
import { getActor } from "@/lib/admin";
import { clientIp, consumeHourlyQuota } from "@/lib/rate-limit";
import { db } from "@/lib/db";
import { aiChat, INTERACTIVE_AI, type AiMessage } from "@/lib/ai-router";
import { getAutoReplySettings } from "@/lib/auto-reply";

/**
 * POST /api/conversations/[id]/suggest
 * AI-drafts a reply suggestion for the agent working the thread.
 * Body: { instruction?: string }  e.g. "be short" / "offer 10% discount"
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to use AI suggestions." }, { status: 403 });
  }
  if (!actor.isAdmin) {
    const quota = consumeHourlyQuota(`ai:${actor.userId ?? clientIp(req)}`, 60);
    if (!quota.allowed) {
      return NextResponse.json(
        { error: `Hourly AI limit reached. Try again in ${Math.ceil(quota.retryAfterSec / 60)} minute(s).` },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } }
      );
    }
  }
  if (!(await canSeeConversation(req, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const instruction = (body.instruction || "").toString().slice(0, 300);

  const conversation = await db.conversation.findUnique({
    where: { id },
    include: {
      contact: { select: { id: true, name: true, company: true, city: true, machineInterest: true, status: true, notes: true, score: true } },
      messages: { orderBy: { createdAt: "asc" }, take: 30, select: { direction: true, body: true } },
    },
  });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const s = await getAutoReplySettings();
  const machines = await db.machine.findMany({ where: { active: true }, take: 8, select: { name: true, category: true, basePrice: true } });
  const catalog = machines.map((m) => `- ${m.name} (${m.category})${m.basePrice ? ` ~INR ${m.basePrice.toLocaleString("en-IN")}` : ""}`).join("\n") || "- (catalog updating)";
  const thread = conversation.messages
    .slice(-10)
    .map((m) => `${m.direction === "IN" ? "Customer" : "We"}: ${m.body.slice(0, 240) || "[media]"}`)
    .join("\n") || "(no messages yet)";

  const messages: AiMessage[] = [
    {
      role: "system",
      content: `${s.aiReplyPersona}\n\nCompany: ${s.companyName}\nCatalog snapshot:\n${catalog}\n\nCustomer: ${conversation.contact?.name || conversation.identifier}${conversation.contact?.company ? ` (${conversation.contact.company})` : ""}${conversation.contact?.machineInterest ? ` - interested in ${conversation.contact.machineInterest}` : ""}\n\nThread:\n${thread}`,
    },
    {
      role: "user",
      content: `Draft a reply the human agent can send on ${conversation.channel}. ${instruction ? `Extra instruction: ${instruction}. ` : ""}Output ONLY the reply text, under 80 words, no quotes.`,
    },
  ];

  const res = await aiChat(messages, INTERACTIVE_AI);
  if (!res.ok) {
    return NextResponse.json({ error: `AI unavailable (${res.tried.join(", ")})`, details: res.errors.join(" | ").slice(0, 300) }, { status: 502 });
  }
  return NextResponse.json({ suggestion: res.content.trim().slice(0, 1200), provider: res.provider });
}
