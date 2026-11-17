import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";

/**
 * Test connection to a self-hosted Evolution API instance (WhatsApp gateway).
 * POST { url, apiKey, instance }
 */
export async function POST(req: NextRequest) {
  const body = await req.json();
  const url = (body.url || "").replace(/\/$/, "");
  const apiKey = body.apiKey || "";
  const instance = body.instance || "";
  if (!url || !apiKey || !instance) {
    return NextResponse.json({ ok: false, error: "url, apiKey and instance are required" }, { status: 400 });
  }
  try {
    const res = await fetch(`${url}/instance/connectionState/${instance}`, {
      headers: { apikey: apiKey },
      signal: AbortSignal.timeout(8000),
    });
    const data = await res.json().catch(() => ({}));
    return NextResponse.json({ ok: res.ok, state: data?.instance?.state || data?.state || "unknown" });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Connection failed" });
  }
}
