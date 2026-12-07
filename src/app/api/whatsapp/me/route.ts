import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sessionUserId } from "@/lib/auth";
import {
  getEvolutionSettings,
  waConnect,
  waConnectionState,
  waCreateInstance,
  waDeleteInstance,
  waSetWebhook,
} from "@/lib/evolution";
import { crmWebhookUrl, memberInstanceName, withInstance } from "@/lib/wa-instances";

/**
 * The signed-in member's OWN WhatsApp number.
 *
 * GET    -> { configured, state }   state: "not_linked" | "open" | "close" | "connecting" | ...
 * POST   { phone? } -> creates the member's instance on first use, points its
 *           webhook at the CRM and returns { ok, qr?, pairingCode?, state }
 * DELETE -> logs the number out and removes the instance
 */

export const runtime = "nodejs";

async function context(req: NextRequest) {
  const userId = sessionUserId(req);
  if (!userId) return { error: "Sign in with your own team account to link your WhatsApp." } as const;
  const base = await getEvolutionSettings();
  if (!base) return { error: "The WhatsApp gateway is not set up yet (Settings > WhatsApp gateway)." } as const;
  const member = await db.teamMember.findUnique({ where: { id: userId }, select: { id: true, name: true, waInstance: true } });
  if (!member) return { error: "Team member not found." } as const;
  return { base, member } as const;
}

export async function GET(req: NextRequest) {
  const ctx = await context(req);
  if ("error" in ctx) return NextResponse.json({ configured: false, state: "not_configured", error: ctx.error });
  if (!ctx.member.waInstance) return NextResponse.json({ configured: true, state: "not_linked" });
  const st = await waConnectionState(withInstance(ctx.base, ctx.member.waInstance));
  return NextResponse.json({ configured: true, state: st.state || "unknown", instance: ctx.member.waInstance });
}

export async function POST(req: NextRequest) {
  const ctx = await context(req);
  if ("error" in ctx) return NextResponse.json({ ok: false, error: ctx.error }, { status: 400 });
  const body = await req.json().catch(() => ({}));
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";

  const instance = ctx.member.waInstance || memberInstanceName(ctx.base, ctx.member);
  const s = withInstance(ctx.base, instance);
  const created = await waCreateInstance(s);
  if (!created.ok) return NextResponse.json({ ok: false, error: created.error }, { status: 502 });
  if (!ctx.member.waInstance) {
    await db.teamMember.update({ where: { id: ctx.member.id }, data: { waInstance: instance } });
  }

  const hook = await crmWebhookUrl();
  if (hook) await waSetWebhook(s, hook);

  const res = await waConnect(s, phone || undefined);
  return NextResponse.json(res, { status: res.ok ? 200 : 502 });
}

export async function DELETE(req: NextRequest) {
  const ctx = await context(req);
  if ("error" in ctx) return NextResponse.json({ ok: false, error: ctx.error }, { status: 400 });
  if (ctx.member.waInstance) {
    await waDeleteInstance(withInstance(ctx.base, ctx.member.waInstance));
    await db.teamMember.update({ where: { id: ctx.member.id }, data: { waInstance: null } });
  }
  return NextResponse.json({ ok: true, state: "not_linked" });
}
