import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";
import { isSafeExternalUrl } from "@/lib/security";

/**
 * Test connection to a self-hosted Evolution API instance (WhatsApp gateway).
 * POST { url, apiKey?, instance, useSavedKey? }
 */
export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const body = await req.json();
  const url = String(body.url || "").replace(/\/$/, "");
  let apiKey = String(body.apiKey || "").trim();
  const instance = String(body.instance || "");
  if (!apiKey && body.useSavedKey) {
    const settings = await db.settings.findUnique({ where: { id: "default" } });
    apiKey = (settings?.evolutionApiKey || "").trim();
  }
  if (!url || !apiKey || !instance) {
    return NextResponse.json({ ok: false, error: "url, apiKey and instance are required" }, { status: 400 });
  }
  // Loopback allowed: Evolution API often runs on the same server as the CRM.
  if (!isSafeExternalUrl(url, { allowLoopback: true })) {
    return NextResponse.json({ ok: false, error: "Invalid or private Evolution API URL" }, { status: 400 });
  }
  try {
    const res = await fetch(`${url}/instance/connectionState/${encodeURIComponent(instance)}`, {
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json({ ok: res.ok, state: data?.instance?.state || data?.state || "unknown" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Connection failed" });
  }
}
