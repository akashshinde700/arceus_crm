import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendWaText, sendWaMedia, waConfigured, isGroupJid } from "@/lib/evolution";
import { fillVars } from "@/lib/campaign-queue";
import { pickSender } from "@/lib/wa-instances";
import { getActor } from "@/lib/admin";
import { sessionUserId } from "@/lib/auth";
import { isMuted } from "@/lib/lead-temp";
import { consumeHourlyQuota } from "@/lib/rate-limit";

const MEMBER_VIEW = { select: { id: true, name: true, color: true, role: true } };
const MEMBER_SEND_QUOTA_PER_HOUR = 60;

function buildWaLink(phone: string, message: string): string {
  const digits = phone.replace(/[^0-9]/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export async function GET(req: NextRequest) {
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to see the WhatsApp log." }, { status: 403 });
  }
  const sp = req.nextUrl.searchParams;
  const contactId = sp.get("contactId");
  const limit = Math.min(Number(sp.get("limit")) || 50, 200);
  const where: Record<string, unknown> = {};
  if (contactId) where.contactId = contactId;
  const logs = await db.whatsAppLog.findMany({
    where,
    include: { contact: { select: { id: true, name: true, company: true } }, sentBy: MEMBER_VIEW },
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
  const actor = await getActor(req);
  if (!actor.isAdmin && !actor.userId) {
    return NextResponse.json({ error: "Sign in again to send WhatsApp messages." }, { status: 403 });
  }
  try {
    const body = await req.json();
    if (!body.toPhone?.trim() || !body.message?.trim()) {
      return NextResponse.json({ error: "toPhone and message are required" }, { status: 400 });
    }
    // A WhatsApp GROUP (JID ending in @g.us): no lead to mute-check and no
    // wa.me deep link exists for groups - delivery is Evolution-API only.
    const group = isGroupJid(String(body.toPhone));
    // Not interested / do-not-contact leads never get WhatsApp - also when the
    // number is typed by hand (matched on the last 10 digits). Groups have no
    // lead record, so the mute check does not apply to them.
    const tail = group ? "" : String(body.toPhone).replace(/\D/g, "").slice(-10);
    const muted = group
      ? null
      : await db.contact.findFirst({
      where: {
        OR: [
          ...(body.contactId ? [{ id: body.contactId as string }] : []),
          ...(tail.length >= 8 ? [{ phone: { contains: tail } }] : []),
        ],
        AND: [{ OR: [{ doNotContact: true }, { status: "LOST" }] }],
      },
      select: { name: true, status: true, doNotContact: true },
    });
    if (muted && isMuted(muted)) {
      return NextResponse.json(
        {
          error: `${muted.name} is marked Not interested - WhatsApp is blocked for this lead. Re-approach the lead (change its status) if they want to talk again.`,
          blocked: true,
        },
        { status: 403 }
      );
    }
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    // Personalize {{name}}/{{company}}/{{city}}/{{machine}} when the send is
    // tied to a contact, so manually typed placeholders still render.
    const contact = body.contactId
      ? await db.contact.findUnique({
          where: { id: body.contactId },
          select: { name: true, company: true, city: true, machineInterest: true },
        })
      : null;
    const text = fillVars(body.message.trim(), contact);
    // Uploaded files live at /uploads/... - the Evolution API gateway needs an
    // absolute URL it can actually download. Settings.appBaseUrl / APP_BASE_URL
    // must win over the request origin: behind nginx the request host can
    // resolve to the server bind address (0.0.0.0:3133), which the gateway
    // cannot fetch - media sends then fail with the video never delivered.
    const rawMedia: string | null = body.mediaUrl?.trim() || null;
    const origin = (settings?.appBaseUrl?.trim() || process.env.APP_BASE_URL || req.nextUrl.origin).replace(/\/$/, "");
    const mediaUrl = rawMedia && rawMedia.startsWith("/")
      ? `${origin}${rawMedia}`
      : rawMedia;

    // A group has no wa.me deep link - delivery must go through the gateway.
    if (group && !(settings && waConfigured(settings))) {
      return NextResponse.json(
        { error: "WhatsApp groups need the Evolution API connected - configure it in Settings > WhatsApp." },
        { status: 400 }
      );
    }

    let status = "SENT";
    let viaApi = false;
    let error: string | null = null;

    // sendWaText/sendWaMedia refuse with an actionable "disconnected - relink"
    // error when the instance is not linked (see linkedError in lib/evolution).
    if (settings && waConfigured(settings)) {
      // gateway sends relay through a real WhatsApp number - cap members like email
      if (!actor.isAdmin) {
        const quota = consumeHourlyQuota(`wa:${actor.userId}`, MEMBER_SEND_QUOTA_PER_HOUR);
        if (!quota.allowed) {
          return NextResponse.json(
            { error: `Hourly WhatsApp send limit reached. Try again in ${Math.ceil(quota.retryAfterSec / 60)} minute(s).` },
            { status: 429, headers: { "Retry-After": String(quota.retryAfterSec) } }
          );
        }
      }
      // the sender's own number when linked, else the lead owner's, else shared.
      // The sender is always derived from the session - a client-supplied
      // sentById must never select which WhatsApp number the message leaves from.
      const sender = await pickSender(settings, {
        memberId: sessionUserId(req) ?? null,
        contactId: body.contactId || null,
      });
      const res = mediaUrl
        ? await sendWaMedia(sender, body.toPhone, mediaUrl, text)
        : await sendWaText(sender, body.toPhone, text);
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
        // Clean text only - the media itself is rendered from the mediaUrl
        // column (the [Media: <url>] suffix was unreachable-host noise).
        message: text,
        template: body.template || null,
        mediaUrl: rawMedia,
        status: status === "FAILED" ? "FAILED" : "SENT",
        error,
        contactId: body.contactId || null,
        dealId: body.dealId || null,
        sentById: sessionUserId(req) ?? null,
      },
      include: { contact: { select: { id: true, name: true, company: true } }, sentBy: MEMBER_VIEW },
    });

    if (status !== "FAILED") {
      await db.activity.create({
        data: {
          type: "WHATSAPP",
          content: `WhatsApp message sent to ${group ? "group" : log.toPhone}${group ? ` ${log.toPhone}` : ""}${mediaUrl ? " (with media)" : ""}`,
          contactId: log.contactId,
          dealId: log.dealId,
          userId: log.sentById,
        },
      });
    }

    return NextResponse.json(
      {
        ...log,
        viaApi,
        // Manual wa.me fallback keeps the media link so the agent can still
        // paste it; when Evolution delivered, keep the prefill text clean.
        // Groups have no wa.me link at all - API delivery only.
        waLink: group ? null : buildWaLink(log.toPhone, viaApi || !mediaUrl ? log.message : `${log.message}\n${mediaUrl}`),
        error,
        note: group
          ? viaApi
            ? mediaUrl
              ? "Delivered to the group via Evolution API with media"
              : "Delivered to the group via Evolution API"
            : `Group send failed${error ? `: ${error}` : ""}`
          : viaApi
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
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to send" }, { status: 500 });
  }
}
