import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendViaSmtp, smtpConfigured } from "@/lib/mailer";
import { sendWaText, sendWaMedia, waConfigured, normalizePhone, mimeForMediaUrl } from "@/lib/evolution";
import { pickSender } from "@/lib/wa-instances";
import { sessionUserId } from "@/lib/auth";
import { canSeeConversation } from "@/lib/inbox-scope";
import { getActor } from "@/lib/admin";

/**
 * GET    /api/conversations/[id]  -> conversation + full message thread
 * PATCH  /api/conversations/[id]  -> { unread: 0 } | { status } | { assignedToId }
 * POST   /api/conversations/[id]  -> send a manual reply { body, mediaUrl? }
 *                                   (WhatsApp via Evolution API, email via SMTP;
 *                                    unconfigured channels are logged SIMULATED
 *                                    so the thread history is never lost)
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!(await canSeeConversation(req, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const conversation = await db.conversation.findUnique({
    where: { id },
    include: {
      contact: {
        select: {
          id: true, name: true, company: true, phone: true, email: true, status: true, score: true,
          city: true, machineInterest: true, doNotContact: true, assignedToId: true,
          assignedTo: { select: { id: true, name: true, color: true } },
        },
      },
      assignedTo: { select: { id: true, name: true, color: true } },
      messages: { orderBy: { createdAt: "asc" }, take: 300 },
    },
  });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(conversation);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (!(await canSeeConversation(req, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const conversation = await db.conversation.findUnique({ where: { id } });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const data: Record<string, unknown> = {};
  if ("unread" in body) data.unread = Math.max(0, Number(body.unread) || 0);
  if (body.status === "OPEN" || body.status === "RESOLVED" || body.status === "ARCHIVED") data.status = body.status;
  if ("assignedToId" in body) {
    // handing a chat to someone else is an admin decision (same as leads)
    if (!(await getActor(req)).isAdmin) return NextResponse.json({ error: "Only admins can reassign chats" }, { status: 403 });
    data.assignedToId = body.assignedToId || null;
  }

  const updated = await db.conversation.update({ where: { id }, data });
  return NextResponse.json(updated);
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as { body?: string; mediaUrl?: string | null };
  const text = (body.body || "").trim();
  const mediaUrl = body.mediaUrl?.trim() || null;
  if (!text && !mediaUrl) {
    return NextResponse.json({ error: "Message body is empty" }, { status: 400 });
  }
  if (!(await canSeeConversation(req, id))) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { contact: { select: { id: true, name: true, phone: true, email: true, doNotContact: true, status: true } } },
  });
  if (!conversation) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (conversation.contact?.doNotContact || conversation.contact?.status === "LOST") {
    return NextResponse.json({ error: "This lead is suppressed (Not Interested / Do Not Contact)" }, { status: 409 });
  }

  const settings = await db.settings.findUnique({ where: { id: "default" } });
  if (!settings) return NextResponse.json({ error: "Settings missing" }, { status: 500 });

  // Absolute URL for the gateway to download: Settings value wins, then env,
  // then the request origin (so media works even before appBaseUrl is set).
  const origin = settings.appBaseUrl?.trim() || process.env.APP_BASE_URL || req.nextUrl.origin;
  const abs = (u: string) => (u.startsWith("/") ? `${origin.replace(/\/$/, "")}${u}` : u);
  const to = conversation.identifier;

  let status = "SENT";
  let error: string | null = null;

  if (conversation.channel === "WHATSAPP") {
    if (!waConfigured(settings)) {
      status = "SIMULATED"; // logged so the thread history is never lost
    } else {
      // reply on the number the lead wrote to, else the replier's / owner's own number
      const sender = await pickSender(settings, {
        instance: conversation.waInstance,
        memberId: sessionUserId(req) || conversation.assignedToId,
        contactId: conversation.contactId,
      });
      const res = mediaUrl
        ? await sendWaMedia(sender, to, abs(mediaUrl), text)
        : await sendWaText(sender, to, text);
      status = res.ok ? "SENT" : "FAILED";
      error = res.ok ? null : res.error || "WhatsApp send failed";
    }
    if (status !== "SIMULATED" && conversation.contactId) {
      await db.whatsAppLog.create({
        data: {
          toPhone: to,
          message: text || "[media only]",
          mediaUrl,
          status,
          contactId: conversation.contactId,
          template: "INBOX_REPLY",
        },
      }).catch(() => undefined);
    }
  } else {
    const email = conversation.contact?.email || to;
    if (!smtpConfigured(settings)) {
      status = "SIMULATED";
    } else {
      const res = await sendViaSmtp(settings as never, {
        to: email,
        subject: conversation.subject ? `Re: ${conversation.subject}` : `Re: your enquiry - ${settings.companyName}`,
        body: `${text}\n\n${settings.emailSignature || ""}`,
      });
      status = res.ok ? "SENT" : "FAILED";
      error = res.ok ? null : res.error || "SMTP send failed";
    }
    if (status !== "SIMULATED" && conversation.contactId) {
      await db.emailLog.create({
        data: {
          toEmail: email,
          subject: conversation.subject ? `Re: ${conversation.subject}` : "Re: your enquiry",
          body: text,
          status,
          error,
          contactId: conversation.contactId,
        },
      }).catch(() => undefined);
    }
  }

  const message = await db.chatMessage.create({
    data: {
      conversationId: id,
      direction: "OUT",
      author: "agent",
      body: text,
      mediaUrl,
      mediaMime: mediaUrl ? mimeForMediaUrl(mediaUrl) : null,
      status,
      error,
      subject: conversation.channel === "EMAIL" ? (conversation.subject ? `Re: ${conversation.subject}` : null) : null,
    },
  });

  await db.conversation.update({
    where: { id },
    data: {
      status: "OPEN",
      lastMessageAt: new Date(),
      lastMessagePreview: `You: ${(text || "[media]").slice(0, 110)}`,
      aiHandled: false,
    },
  });

  if (conversation.contactId) {
    await db.activity.create({
      data: {
        type: conversation.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL",
        content: `Inbox reply sent (${status}): ${text.slice(0, 120) || "[media]"}`,
        contactId: conversation.contactId,
      },
    });
  }

  return NextResponse.json({ message, status, error }, { status: status === "FAILED" ? 502 : 201 });
}
