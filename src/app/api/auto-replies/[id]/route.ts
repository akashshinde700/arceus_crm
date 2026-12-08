import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { db } from "@/lib/db";

/** PUT /api/auto-replies/[id] -> update rule. DELETE -> remove rule. */
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    const body = await req.json();
    const data: Record<string, unknown> = {};
    if ("name" in body) data.name = (body.name || "").trim().slice(0, 80);
    if ("channel" in body && ["ALL", "WHATSAPP", "EMAIL"].includes(body.channel)) data.channel = body.channel;
    if ("matchType" in body && ["CONTAINS_ANY", "CONTAINS_ALL", "REGEX"].includes(body.matchType)) data.matchType = body.matchType;
    if ("keywords" in body) data.keywords = (body.keywords || "").slice(0, 500);
    if ("replyText" in body) data.replyText = (body.replyText || "").trim();
    if ("mediaUrl" in body) data.mediaUrl = body.mediaUrl?.trim() || null;
    if ("priority" in body) data.priority = Math.max(1, Math.min(999, Number(body.priority) || 10));
    if ("enabled" in body) data.enabled = Boolean(body.enabled);
    if ("aiEnhance" in body) data.aiEnhance = Boolean(body.aiEnhance);

    const rule = await db.autoReplyRule.update({ where: { id }, data });
    return NextResponse.json(rule);
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to update rule" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin(req);
  if (denied) return denied;
  const { id } = await params;
  try {
    await db.autoReplyRule.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[api] request failed:", e);
    return NextResponse.json({ error: "Failed to delete rule" }, { status: 500 });
  }
}
