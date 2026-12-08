import { NextRequest, NextResponse } from "next/server";
import { handleInboundMessage } from "@/lib/auto-reply";
import { verifyWebhookToken } from "@/lib/auth";
import { isSafeExternalUrl } from "@/lib/security";

/**
 * Inbound email webhook - turns any inbound-mail bridge into a conversation.
 *
 * Works with a generic JSON body (send this from an IMAP poller, SendGrid
 * Inbound Parse transformer, Zapier email trigger, etc.):
 *
 * {
 *   "from": "buyer@example.com",          // or { "email": "...", "name": "..." }
 *   "to": "sales@arceus.in",              // optional
 *   "subject": "Need filling machine",
 *   "text": "Please share quotation",     // or "html" (tags stripped)
 *   "messageId": "<abc@mail.example>",    // optional dedup key
 *   "attachments": [{ "url": "https://..." }]  // optional (first one kept)
 * }
 *
 * GET returns setup instructions.
 */

export async function GET() {
  return NextResponse.json({
    ok: true,
    webhook: "Inbound email webhook",
    fields: { from: "required", subject: "optional", text: "required (or html)", messageId: "optional dedup key", attachments: "optional [{url}]" },
  });
}

interface EmailWebhookPayload {
  from?: string | { email?: string; address?: string; name?: string };
  to?: string;
  subject?: string;
  text?: string;
  body?: string;
  html?: string;
  messageId?: string;
  attachments?: { url?: string; filename?: string; mimeType?: string }[];
}

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .trim();
}

function extractEmail(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const m = raw.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
  return m ? m[0].toLowerCase() : null;
}

export async function POST(req: NextRequest) {
  try {
    // Fail closed: without a configured secret this endpoint would let anyone
    // inject fake inbound mail - and the auto-reply engine would answer the
    // spoofed sender with real outbound mail on our SMTP reputation.
    if (!(process.env.EMAIL_WEBHOOK_SECRET || "").trim()) {
      console.error("[webhooks/email] rejected POST: EMAIL_WEBHOOK_SECRET is not configured");
      return NextResponse.json({ error: "Webhook not configured (set EMAIL_WEBHOOK_SECRET)" }, { status: 503 });
    }
    if (!verifyWebhookToken(req, process.env.EMAIL_WEBHOOK_SECRET)) {
      return NextResponse.json({ error: "Unauthorized webhook caller" }, { status: 401 });
    }
    const payload = (await req.json().catch(() => null)) as EmailWebhookPayload | null;
    if (!payload) return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });

    const fromObj = typeof payload.from === "object" ? payload.from : null;
    const fromRaw = typeof payload.from === "string" ? payload.from : fromObj?.name || null;
    const email = extractEmail(typeof payload.from === "string" ? payload.from : fromObj?.email || fromObj?.address);
    if (!email) {
      return NextResponse.json({ error: "Could not extract sender email from 'from'" }, { status: 400 });
    }

    const text =
      (payload.text || payload.body || (payload.html ? stripHtml(payload.html) : "") || "").trim();
    const attachments = (payload.attachments || []).filter((a) => a?.url && isSafeExternalUrl(a.url));
    const firstMedia = attachments[0] || null;

    if (!text && !firstMedia) {
      return NextResponse.json({ error: "Message has no body" }, { status: 400 });
    }

    const result = await handleInboundMessage({
      channel: "EMAIL",
      identifier: email,
      body: text,
      fromName: fromRaw,
      subject: payload.subject || null,
      mediaUrl: firstMedia?.url || null,
      mediaMime: firstMedia?.mimeType || null,
      mediaName: firstMedia?.filename || null,
      externalId: payload.messageId || null,
    });

    return NextResponse.json({
      received: true,
      conversationId: result.conversationId,
      contactId: result.contactId,
      autoReply: result.replied ? { mode: result.mode, reply: result.reply?.slice(0, 200), rule: result.ruleName || null } : null,
    });
  } catch (e) {
    console.error("[webhooks/email]", e);
    return NextResponse.json({ received: true, error: "processing failed" });
  }
}
