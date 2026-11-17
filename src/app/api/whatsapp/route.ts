import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendWaText, sendWaMedia, waConfigured } from "@/lib/evolution";

function buildWaLink(phone: string, message: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const contactId = sp.get("contactId");
  const limit = Math.min(Number(sp.get("limit")) || 50, 200);
  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  const logs = await db.whatsAppLog.findMany({
    where,
    include: { contact: { select: { id: true, name: true, company: true } }, sentBy: true },
    orderBy: { createdAt: "desc" },
    take: limit,
  });
  return NextResponse.json(logs);
}

/**
 * Log a WhatsApp message and return a wa.me deep link so the agent can open
 * WhatsApp (web/app) with the message pre-filled. If Evolution API is
 * configured in Settings, also try to send directly via the gateway.
 * Media: pass { mediaUrl } to attach an image/PDF (Evolution API sendMedia).
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    if (!body.toPhone?.trim() || !body.message?.trim()) {
      return NextResponse.json({ error: "toPhone and message are required" }, { status: 400 });
    }
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    // Uploaded files are stored at /uploads/... - Evolution API needs an absolute URL
    const rawMedia: string | null = body.mediaUrl?.trim() || null;
    const mediaUrl = rawMedia && rawMedia.startsWith("/")
      ? `${req.nextUrl.origin}${rawMedia}`
      : rawMedia;

    let status = "SENT";
    let viaApi = false;
    let error: string | null = null;

    if (settings && waConfigured(settings)) {
      const res = mediaUrl
        ? await sendWaMedia(settings, body.toPhone, mediaUrl, body.message)
        : await sendWaText(settings, body.toPhone, body.message);
      if (res.ok) {
        status = "SENT";
        viaApi = true;
      } else {
        status = "FAILED";
        error = res.error || "Evolution API send failed";
      }
    }

    const log = await db.whatsAppLog.create({
      data: {
        toPhone: body.toPhone.trim(),
        message: mediaUrl ? `${body.message.trim()}\n[Media: ${mediaUrl}]` : body.message.trim(),
        template: body.template || null,
        mediaUrl: rawMedia,
        status: status === "FAILED" ? "FAILED" : "SENT",
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        sentById: body.sentById || null,
      },
      include: { contact: true, sentBy: true },
    });

    if (status !== "FAILED") {
      await db.activity.create({
        data: { type: "WHATSAPP", content: `WhatsApp message sent to ${log.toPhone}${mediaUrl ? " (with media)" : ""}`, contactId: log.contactId, dealId: log.dealId, userId: log.sentById },
      });
    }

    return NextResponse.json(
      {
        ...log,
        viaApi,
        waLink: buildWaLink(log.toPhone, log.message),
        error,
        note: viaApi
          ? mediaUrl
            ? "Delivered via Evolution API with media"
            : "Delivered via Evolution API"
          : status === "FAILED"
            ? `Evolution API send failed${error ? `: ${error}` : ""} - open wa.me link to send manually`
            : "Open the wa.me link to send this message via WhatsApp",
      },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to send" }, { status: 500 });
  }
}
