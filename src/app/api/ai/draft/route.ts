import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { aiChat, extractJson, INTERACTIVE_AI } from "@/lib/ai-router";
import { getActor } from "@/lib/admin";
import { clientIp, consumeHourlyQuota } from "@/lib/rate-limit";

const MEMBER_AI_QUOTA_PER_HOUR = 60;
const cap = (v: unknown, max: number) => String(v || "").slice(0, max);

/**
 * AI-assisted drafting for emails and WhatsApp follow-up messages.
 * POST { channel: "email" | "whatsapp", contactId?, goal, tone?, extra? }
 */
export async function POST(req: NextRequest) {
  // AI calls cost money - signed-in users only, with an hourly cap for members
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to use AI drafting." }, { status: 403 });
  }
  if (!actor.isAdmin) {
    const quota = consumeHourlyQuota(`ai:${actor.userId ?? clientIp(req)}`, MEMBER_AI_QUOTA_PER_HOUR);
    if (!quota.allowed) {
      return NextResponse.json(
        { error: `Hourly AI limit reached. Try again in ${Math.ceil(quota.retryAfterSec / 60)} minute(s).` },
        { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } }
      );
    }
  }
  try {
    const body = await req.json();
    const channel = body.channel === "whatsapp" ? "whatsapp" : "email";
    const goal = cap(body.goal, 500).trim();
    if (!goal) return NextResponse.json({ error: "goal (what the message should achieve) is required" }, { status: 400 });

    let contact: {
      name: string;
      company: string | null;
      position: string | null;
      city: string | null;
      status: string;
      notes: string | null;
    } | null = null;
    if (body.contactId) {
      const found = await db.contact.findUnique({
        where: { id: body.contactId },
        select: { name: true, company: true, position: true, city: true, status: true, notes: true },
      });
      contact = found;
    }

    const settings = await db.settings.findUnique({ where: { id: "default" } });
    const companyName = settings?.companyName || "our company";

    const contactCtx = contact
      ? `Contact details: name=${contact.name}, company=${contact.company || "unknown"}, position=${contact.position || "unknown"}, city=${contact.city || "unknown"}, current status=${contact.status}. Notes: ${contact.notes || "none"}.`
      : "No specific contact - write a generic template with {{name}} placeholder.";

    const tone = cap(body.tone, 60) || "professional and friendly";
    const extraText = cap(body.extra, 1000).trim();
    const extra = extraText ? `Additional context from the sales rep: ${extraText}` : "";

    const system =
      channel === "email"
        ? `You are an expert B2B sales email writer for "${companyName}". Write concise, high-converting sales/follow-up emails. Always respond with valid JSON only, in this exact shape: {"subject": string, "body": string}. The email body should be plain text (no markdown), 120-180 words, with a clear call to action.`
        : `You are an expert WhatsApp sales message writer for "${companyName}". Write short (max 90 words), warm, conversational messages that get replies. No markdown, no asterisks. Always respond with valid JSON only, in this exact shape: {"message": string}.`;

    const user = `Write a ${tone} ${channel === "email" ? "email" : "WhatsApp message"} with this goal: "${goal}". ${contactCtx} ${extra}`;

    const routed = await aiChat(
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      { maxTokens: 1200, ...INTERACTIVE_AI }
    );
    if (!routed.ok) {
      return NextResponse.json({ error: routed.errors.join("; ") || "All AI providers failed" }, { status: 502 });
    }

    const raw = routed.content;
    let parsed = extractJson<{ subject?: string; body?: string; message?: string }>(raw) || {};
    if (!parsed.subject && !parsed.message && raw) {
      // Fallback: treat whole response as the message body
      parsed = channel === "email" ? { subject: `Follow-up: ${goal}`, body: raw } : { message: raw };
    }

    if (channel === "email") {
      if (!parsed.subject || !parsed.body) return NextResponse.json({ error: "AI returned an incomplete email" }, { status: 502 });
      return NextResponse.json({ channel, subject: parsed.subject, body: parsed.body });
    }
    if (!parsed.message) return NextResponse.json({ error: "AI returned an incomplete message" }, { status: 502 });
    return NextResponse.json({ channel, message: parsed.message });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "AI drafting failed" }, { status: 500 });
  }
}
