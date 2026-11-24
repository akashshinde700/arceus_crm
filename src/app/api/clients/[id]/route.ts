import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * GET    /api/clients/[id]  -> client detail + its prospects + hunt history
 * PATCH  /api/clients/[id]  -> update profile / outreach templates
 * DELETE /api/clients/[id]  -> remove client (prospects stay, unlinked)
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const client = await db.clientProfile.findUnique({
    where: { id },
    include: {
      contacts: { orderBy: { score: "desc" }, take: 200 },
      hunts: { orderBy: { startedAt: "desc" }, take: 20 },
    },
  });
  if (!client) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(client);
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    const body = await req.json();
    const existing = await db.clientProfile.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Not found" }, { status: 404 });

    const data: Record<string, unknown> = {};
    for (const key of [
      "name",
      "website",
      "contactName",
      "contactEmail",
      "contactPhone",
      "about",
      "businessModel",
      "targetAudience",
      "icpBusinessTypes",
      "icpLocations",
      "pitchAngle",
      "senderName",
      "emailSubject",
      "emailBody",
      "waBody",
      "mediaUrl",
      "scrapeNote",
    ]) {
      if (key in body) data[key] = body[key] === "" ? null : body[key];
    }
    if ("active" in body) data.active = Boolean(body.active);

    const client = await db.clientProfile.update({ where: { id }, data });
    return NextResponse.json(client);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update client" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  try {
    await db.clientProfile.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to delete client" }, { status: 500 });
  }
}
