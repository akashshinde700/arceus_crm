import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import { handleInboundMessage } from "@/lib/auto-reply";
import { isSafeExternalUrl, safeExtForMime } from "@/lib/security";
import { verifyWebhookToken } from "@/lib/auth";

/**
 * Evolution API webhook receiver - inbound WhatsApp messages.
 *
 * Point your Evolution instance webhook URL to:
 *   POST {CRM_BASE}/api/webhooks/whatsapp
 *
 * Handles MESSAGES_UPSERT / messages.upsert events (v1 + v2 payload shapes),
 * extracts text + media (URL or base64), saves base64 media to /uploads and
 * hands the message to the auto-reply engine. Always answers 200 fast so the
 * gateway does not retry.
 */

export const runtime = "nodejs";

const MAX_B64_BYTES = 15 * 1024 * 1024;

interface EvolutionMsgKey {
  remoteJid?: string;
  fromMe?: boolean;
  id?: string;
}

interface EvolutionMediaPart {
  caption?: string;
  url?: string;
  base64?: string;
  mimetype?: string;
  fileName?: string;
  filename?: string;
}

interface EvolutionMessageBody {
  key?: EvolutionMsgKey;
  pushName?: string;
  message?: {
    conversation?: string;
    extendedTextMessage?: { text?: string };
    imageMessage?: EvolutionMediaPart;
    videoMessage?: EvolutionMediaPart;
    documentMessage?: EvolutionMediaPart;
    audioMessage?: EvolutionMediaPart;
    documentWithCaptionMessage?: { message?: { documentMessage?: EvolutionMediaPart } };
  };
  messageType?: string;
}

interface EvolutionWebhookPayload {
  event?: string;
  instance?: string;
  data?: EvolutionMessageBody | EvolutionMessageBody[];
  messages?: EvolutionMessageBody[]; // some versions emit a flat array
}

function extractText(msg: EvolutionMessageBody): string {
  const m = msg.message || {};
  return (
    m.conversation ||
    m.extendedTextMessage?.text ||
    m.imageMessage?.caption ||
    m.videoMessage?.caption ||
    m.documentMessage?.caption ||
    m.documentWithCaptionMessage?.message?.documentMessage?.caption ||
    ""
  ).trim();
}

function extractMedia(msg: EvolutionMessageBody): { url: string | null; mime: string | null; name: string | null } {
  const m = msg.message || {};
  const part: EvolutionMediaPart | undefined =
    m.imageMessage ||
    m.videoMessage ||
    m.documentMessage ||
    m.audioMessage ||
    m.documentWithCaptionMessage?.message?.documentMessage;
  if (!part) return { url: null, mime: null, name: null };
  const mime = part.mimetype || null;
  const name = part.fileName || part.filename || null;
  if (part.url && isSafeExternalUrl(part.url)) return { url: part.url, mime, name };
  if (part.base64) return { url: `base64:${part.base64}`, mime, name };
  return { url: null, mime, name };
}

function sanitizeName(name: string): string {
  const stem = name.replace(/\.[^.]+$/, "");
  return (
    stem
      .normalize("NFKD")
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(-60) || "wa-media"
  );
}

async function persistBase64(base64: string, mime: string | null, name: string | null): Promise<string | null> {
  try {
    if (base64.length > MAX_B64_BYTES) return null;
    const ext = safeExtForMime(mime);
    if (!ext) return null; // Reject unsafe/unknown types (e.g. SVG, HTML, executables)
    const bytes = Buffer.from(base64, "base64");
    const stored = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}-${sanitizeName(name || "wa-media")}.${ext}`;
    const dir = path.join(process.cwd(), "public", "uploads");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, stored), bytes);
    return `/uploads/${stored}`;
  } catch {
    return null;
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    webhook: "Evolution API WhatsApp webhook",
    setup: "Set the Evolution instance webhook to POST this URL (event: MESSAGES_UPSERT).",
  });
}

export async function POST(req: NextRequest) {
  try {
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    const expectedSecret = process.env.WHATSAPP_WEBHOOK_SECRET || settings?.evolutionApiKey || "";
    if (expectedSecret && !verifyWebhookToken(req, expectedSecret)) {
      return NextResponse.json({ error: "Unauthorized webhook caller" }, { status: 401 });
    }
    const payload = (await req.json().catch(() => null)) as EvolutionWebhookPayload | null;
    if (!payload) return NextResponse.json({ received: true, processed: 0 });

    const event = (payload.event || "").toUpperCase();
    const list: EvolutionMessageBody[] = Array.isArray(payload.data)
      ? payload.data
      : payload.data
        ? [payload.data]
        : payload.messages || [];

    if (event && !["MESSAGES_UPSERT", "MESSAGES.UPSERT"].includes(event)) {
      return NextResponse.json({ received: true, processed: 0, skipped: event });
    }

    let processed = 0;
    const autoReplies: { from: string; mode: string; reply?: string }[] = [];

    for (const msg of list) {
      const key = msg.key || {};
      if (key.fromMe) continue;
      const jid = key.remoteJid || "";
      if (!jid || jid.endsWith("@g.us") || jid === "status@broadcast") continue; // groups & status
      const phone = jid.split("@")[0]?.split(":")[0];
      if (!phone || !/^[0-9]+$/.test(phone)) continue;

      const body = extractText(msg);
      const media = extractMedia(msg);
      if (!body && !media.url) continue;

      let mediaUrl = media.url;
      if (mediaUrl?.startsWith("base64:")) {
        mediaUrl = await persistBase64(mediaUrl.slice(7), media.mime, media.name);
      }

      const result = await handleInboundMessage({
        channel: "WHATSAPP",
        identifier: phone,
        body,
        fromName: msg.pushName || null,
        mediaUrl,
        mediaMime: media.mime,
        mediaName: media.name,
        externalId: key.id || null,
      });
      processed++;
      if (result.replied) autoReplies.push({ from: phone, mode: result.mode, reply: result.reply?.slice(0, 120) });
    }

    return NextResponse.json({ received: true, processed, autoReplies });
  } catch (e) {
    console.error("[webhooks/whatsapp]", e);
    // still 200 - webhook endpoints must never bubble errors to the gateway
    return NextResponse.json({ received: true, error: e instanceof Error ? e.message : "processing failed" });
  }
}
