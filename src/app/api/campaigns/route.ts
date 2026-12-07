import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { kickCampaign, fillVars } from "@/lib/campaign-queue";
import { getActor } from "@/lib/admin";
import { isMuted } from "@/lib/lead-temp";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const limit = Math.min(Number(sp.get("limit")) || 30, 100);
  const campaigns = await db.campaign.findMany({
    orderBy: { createdAt: "desc" },
    take: limit,
    include: {
      messages: {
        select: { id: true, status: true, toName: true, to: true, error: true, sentAt: true, contactId: true },
        orderBy: { createdAt: "asc" },
        take: 500,
      },
    },
  });
  return NextResponse.json(campaigns);
}

interface CreateCampaignBody {
  name?: string;
  channel: "EMAIL" | "WHATSAPP";
  subject?: string;
  body: string;
  mediaUrl?: string;
  attachments?: { url: string; filename?: string }[];
  audience: {
    statuses?: string[];
    sources?: string[];
    tag?: string;
    contactIds?: string[];
    includeLost?: boolean;
  };
}

/**
 * Create + start a bulk outreach campaign.
 * Audience = explicit contactIds OR filters (statuses/sources/tag).
 * Recipients flagged Not-Interested / LOST / Do-Not-Contact are excluded at
 * snapshot time and again at send time by the queue.
 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CreateCampaignBody;
    const channel = body.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL";
    if (!body.body?.trim()) {
      return NextResponse.json({ error: "Message body is required" }, { status: 400 });
    }
    if (channel === "EMAIL" && !body.subject?.trim()) {
      return NextResponse.json({ error: "Email subject is required" }, { status: 400 });
    }

    // Callers (non-admins) may only message leads assigned to them.
    const actor = await getActor(req);
    const ownerScope: Record<string, unknown> = actor.isAdmin ? {} : { assignedToId: actor.userId ?? "__none__" };

    // Build recipient list
    let candidates;
    if (body.audience?.contactIds?.length) {
      candidates = await db.contact.findMany({ where: { id: { in: body.audience.contactIds }, ...ownerScope } });
    } else {
      const where: Record<string, unknown> = { ...ownerScope };
      const statuses = (body.audience?.statuses || []).filter(Boolean);
      const sources = (body.audience?.sources || []).filter(Boolean);
      if (statuses.length) where.status = { in: statuses };
      if (sources.length) where.source = { in: sources };
      if (body.audience?.tag) where.tags = { contains: body.audience.tag };
      if (!statuses.length && !body.audience?.includeLost) {
        where.status = { not: "LOST" }; // default: never bulk-blast Not-Interested leads
      }
      candidates = await db.contact.findMany({ where });
    }

    // Final suppression + channel-validity filter
    const recipients = candidates.filter((c) => {
      if (isMuted(c)) return false; // Not interested / do-not-contact: never
      if (channel === "EMAIL") return Boolean(c.email?.includes("@"));
      return Boolean(c.phone);
    });

    if (recipients.length === 0) {
      return NextResponse.json(
        {
          error:
            channel === "EMAIL"
              ? `No eligible recipients with an email address (Not-Interested leads are always excluded${actor.isAdmin ? "" : "; only your own leads can be messaged"})`
              : `No eligible recipients with a phone number (Not-Interested leads are always excluded${actor.isAdmin ? "" : "; only your own leads can be messaged"})`,
        },
        { status: 400 }
      );
    }
    if (recipients.length > 500) {
      return NextResponse.json({ error: "Max 500 recipients per campaign" }, { status: 400 });
    }

    const campaign = await db.campaign.create({
      data: {
        name: body.name?.trim() || `Bulk ${channel === "EMAIL" ? "Email" : "WhatsApp"} - ${new Date().toLocaleString("en-IN")}`,
        channel,
        status: "RUNNING",
        subject: channel === "EMAIL" ? body.subject!.trim() : null,
        body: body.body.trim(),
        mediaUrl: body.mediaUrl?.trim() || null,
        attachments:
          channel === "EMAIL" && Array.isArray(body.attachments) && body.attachments.length
            ? JSON.stringify(body.attachments.filter((a) => a?.url).slice(0, 8))
            : null,
        total: recipients.length,
        messages: {
          create: recipients.map((c) => ({
            contactId: c.id,
            to: channel === "EMAIL" ? (c.email as string) : (c.phone as string),
            toName: c.name,
          })),
        },
      },
      include: { messages: true },
    });

    kickCampaign(campaign.id);

    return NextResponse.json(
      {
        ...campaign,
        preview: fillVars(body.body, recipients[0]),
        note: `Campaign started. ${recipients.length} recipients. ${
          channel === "WHATSAPP"
            ? "WhatsApp messages go out with a random 12-120s human-like delay between each send (anti-block)."
            : "Emails go out with a random 3-10s delay between each send."
        }`,
      },
      { status: 201 }
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to create campaign" }, { status: 500 });
  }
}
