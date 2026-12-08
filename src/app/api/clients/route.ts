import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { runClientScrape } from "@/lib/client-scraper";
import { isSafeExternalUrl } from "@/lib/security";

/**
 * GET  /api/clients         -> all client profiles (+ prospect counts)
 * POST /api/clients         -> add client by website URL (auto-starts scrape + AI understanding)
 */
export async function GET() {
  const clients = await db.clientProfile.findMany({
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { contacts: true, hunts: true } },
      hunts: { orderBy: { startedAt: "desc" }, take: 1, select: { id: true, status: true, imported: true, location: true, startedAt: true } },
    },
  });
  return NextResponse.json(clients);
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  try {
    const body = await req.json();
    let website = String(body.website || "").trim();
    if (!website) return NextResponse.json({ error: "Website URL is required" }, { status: 400 });
    if (!/^https?:\/\//i.test(website)) website = `https://${website}`;
    if (!isSafeExternalUrl(website)) {
      return NextResponse.json({ error: "Invalid or private website URL" }, { status: 400 });
    }

    const name = String(body.name || "").trim() || website.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];

    const client = await db.clientProfile.create({
      data: {
        name,
        website,
        contactName: String(body.contactName || "").trim() || null,
        contactEmail: String(body.contactEmail || "").trim() || null,
        contactPhone: String(body.contactPhone || "").trim() || null,
        senderName: body.contactName?.trim() || name,
        scrapeStatus: "PENDING",
      },
    });

    // Fire-and-forget deep scrape + AI understanding (UI polls scrapeStatus)
    runClientScrape(client.id).catch(() => {});

    return NextResponse.json(client, { status: 201 });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to create client" }, { status: 500 });
  }
}
