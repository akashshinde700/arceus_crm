import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { runClientScrape } from "@/lib/client-scraper";

/** POST /api/clients/[id]/scrape -> re-run deep website scrape + AI understanding (fire and forget). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  // Fire-and-forget: the UI polls the client's scrapeStatus field.
  runClientScrape(id).catch(() => {});
  return NextResponse.json({ ok: true, status: "RUNNING" }, { status: 202 });
}
