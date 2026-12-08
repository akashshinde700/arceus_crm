import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { kickCampaign } from "@/lib/campaign-queue";

/**
 * POST /api/clients/[id]/outreach
 * Body: { channel: "EMAIL" | "WHATSAPP", contactIds?: string[] }
 * Sends the client's product pitch to its prospects via the humanized
 * campaign queue - branded AS the client (their sender name + signature).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = await req.json();
    const channel = body.channel === "WHATSAPP" ? "WHATSAPP" : "EMAIL";

    const client = await db.clientProfile.findUnique({ where: { id } });
    if (!client) return NextResponse.json({ error: "Client not found" }, { status: 404 });

    const template = channel === "EMAIL" ? client.emailBody : client.waBody;
    if (!template?.trim()) {
      return NextResponse.json(
        { error: `Client outreach template not ready. Let the AI finish understanding the website, then check the Outreach tab.` },
        { status: 400 }
      );
    }
    const subject = client.emailSubject?.trim() || `${client.name} - for ${"{{company}}"}`;

    // Recipients: explicit selection or ALL of this client's prospects
    const where = body.contactIds?.length
      ? { id: { in: body.contactIds }, clientId: client.id }
      : { clientId: client.id };
    const candidates = await db.contact.findMany({ where });

    const recipients = candidates.filter((c) => {
      if (c.doNotContact || c.status === "LOST") return false;
      return channel === "EMAIL" ? Boolean(c.email?.includes("@")) : Boolean(c.phone);
    });

    if (!recipients.length) {
      return NextResponse.json(
        {
          error:
            channel === "EMAIL"
              ? "No prospects of this client have an email address"
              : "No prospects of this client have a phone number",
        },
        { status: 400 }
      );
    }

    const signature = [client.senderName || client.contactName || "", client.name, client.website]
      .filter(Boolean)
      .join("\n")
      .trim();

    const campaign = await db.campaign.create({
      data: {
        name: `Client: ${client.name} - ${channel === "EMAIL" ? "Email" : "WhatsApp"} outreach`,
        channel,
        status: "RUNNING",
        subject: channel === "EMAIL" ? subject : null,
        body: template.trim(),
        mediaUrl: client.mediaUrl?.trim() || null,
        system: false,
        fromName: client.senderName || client.name,
        signature,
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
        note: `Outreach started for ${recipients.length} prospects of ${client.name}. ${
          channel === "WHATSAPP"
            ? "WhatsApp sends use a random 12-120s human-like delay."
            : "Emails use a random 3-10s delay."
        }`,
      },
      { status: 201 }
    );
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to start outreach" }, { status: 500 });
  }
}
