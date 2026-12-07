import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { getEvolutionSettings, waConnect, waConnectionState, waSetWebhook } from "@/lib/evolution";
import { crmWebhookUrl } from "@/lib/wa-instances";

/**
 * WhatsApp gateway link status + relink, using the SAVED Evolution settings.
 *
 * GET  /api/whatsapp/connection            -> { configured, state }
 * POST /api/whatsapp/connection { phone? } -> { ok, state, qr?, pairingCode? }
 *
 * POST never touches an already-open session (waConnect returns early), so a
 * stray click cannot log out a working number.
 */

export const runtime = "nodejs";

export async function GET() {
  const s = await getEvolutionSettings();
  if (!s) return NextResponse.json({ configured: false, state: "not_configured" });
  const st = await waConnectionState(s);
  return NextResponse.json({ configured: true, state: st.state || "unknown", error: st.error });
}

export async function POST(req: NextRequest) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const s = await getEvolutionSettings();
  if (!s) {
    return NextResponse.json({ ok: false, error: "Save the Evolution API URL, key and instance first." }, { status: 400 });
  }
  const body = await req.json().catch(() => ({}));
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  // also repairs a webhook saved with byEvents=true (inbound 401s)
  const hook = await crmWebhookUrl();
  if (hook) await waSetWebhook(s, hook);
  const res = await waConnect(s, phone || undefined);
  return NextResponse.json(res, { status: res.ok ? 200 : 502 });
}
